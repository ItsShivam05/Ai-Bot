import { app, BrowserWindow, Menu, Tray, globalShortcut, ipcMain, nativeImage, screen, session, shell } from 'electron'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { PROVIDER_IDS, VOICE_STYLES, type VoiceStyle } from '../shared/constants'
import type { AppMode, AppState, LLMSettings, MemoryView, SettingsView, VoiceComponentId, VoiceSettings } from '../shared/types'
import { ChatService } from './chat/ChatService'
import { GroqProvider } from './llm/groq'
import { OllamaProvider } from './llm/ollama'
import type { LLMProvider } from './llm/provider'
import { LLMRouter } from './llm/router'
import { openDb, type DB } from './memory/db'
import { FallbackEmbedder, OllamaEmbedder, TransformersEmbedder, type Embedder } from './memory/embeddings'
import { MemoryStore } from './memory/MemoryStore'
import { applySeed, loadSeedFile, type Companion } from './memory/seed'
import { DEFAULT_PERSONA } from './persona/types'
import { installComponent, voiceStatus } from './voice/installer'
import { voicePaths } from './voice/paths'
import { VoiceService } from './voice/VoiceService'
import { clearSecret, getSecret, hasSecret, setSecret, wipeSecrets } from './secrets'
import { loadSettings, saveSettings, wipeSettings } from './store'

const ONBOARDING_SIZE = { width: 460, height: 700 }
const FLOATING_SIZE = { width: 420, height: 680 }
const HOTKEY = 'Control+Shift+Space'
const isDev = !app.isPackaged

let win: BrowserWindow | null = null
let tray: Tray | null = null
let cursorTimer: NodeJS.Timeout | null = null

const EXTERNAL_HOSTS = new Set(['ollama.com', 'console.groq.com'])

function buildRouter(): LLMRouter {
  const llm = loadSettings().llm
  const make: Record<LLMSettings['providerOrder'][number], () => LLMProvider> = {
    ollama: () => new OllamaProvider(llm.ollamaModel),
    groq: () => new GroqProvider(llm.groqModel, () => getSecret('groq'))
  }
  return new LLMRouter(llm.providerOrder.map((id) => make[id]()))
}

let db: DB | null = null
let store: MemoryStore | null = null
let chat: ChatService | null = null

/** Ollama embeddings first, in-process transformers.js as fallback. Built per call so a changed model name applies. */
const transformers = new TransformersEmbedder()
const embedder: Embedder = {
  embed: (text) => new FallbackEmbedder([new OllamaEmbedder(loadSettings().llm.embedModel), transformers]).embed(text)
}

const dbFile = (): string => join(app.getPath('userData'), 'saathi.db')

function initMemory(): void {
  db = openDb(dbFile())
  store = new MemoryStore(db, embedder)
  chat = new ChatService({
    getRouter: buildRouter,
    getPersona: () => ({ ...DEFAULT_PERSONA, ...companionOverrides() }),
    getOllamaModel: () => loadSettings().llm.ollamaModel,
    store,
    devLog: isDev ? (l) => console.log(l) : undefined
  })
}

function companionOverrides(): Companion {
  try {
    return JSON.parse(store?.getSetting('companion') ?? '{}') as Companion
  } catch {
    return {}
  }
}

/** personal/about-me.json (project folder in dev) or %APPDATA%/saathi/about-me.json: facts you give her up front. */
async function importPersonalSeed(): Promise<void> {
  if (!store) return
  const found = loadSeedFile([join(app.getAppPath(), 'personal', 'about-me.json'), join(app.getPath('userData'), 'about-me.json')])
  if (!found) return
  if ('error' in found) return console.warn(`[seed] invalid about-me.json, ignored: ${found.error}`)
  const changed = await applySeed(store, found.seed, found.hash)
  if (isDev) console.log(`[seed] ${changed ? 'imported' : 'unchanged'}: ${found.path}`)
}

function memoryView(): MemoryView {
  const profile = store?.getProfile() ?? {}
  const { hindi_ratio: ratio, ...rest } = profile
  const mood = store?.getMood()
  return {
    memories: (store?.listMemories() ?? []).map((m) => ({ id: m.id, text: m.text, importance: m.importance, createdAt: m.createdAt, kind: m.kind, source: m.source, asOf: m.asOf })),
    profile: rest,
    hindiRatio: ratio !== undefined && Number.isFinite(Number(ratio)) ? Number(ratio) : null,
    mood: mood ? { value: mood.value, reason: mood.reason } : null,
    summary: store?.getSetting('rolling_summary') ?? '',
    core: ((): string[] => { try { return JSON.parse(store?.getSetting('core_facts') ?? '[]') as string[] } catch { return [] } })()
  }
}

/** "Delete all my data": database, API keys and settings. The app then restarts (or quits in dev). */
function deleteAllData(): void {
  db?.close()
  db = null
  store = null
  chat = null
  for (const suffix of ['', '-wal', '-shm']) rmSync(dbFile() + suffix, { force: true })
  wipeSecrets()
  wipeSettings()
  if (app.isPackaged) app.relaunch()
  app.exit(0)
}

const settingsView = (): SettingsView => ({ llm: loadSettings().llm, hasKey: { groq: hasSecret('groq'), sarvam: hasSecret('sarvam'), gemini: hasSecret('gemini') }, voice: loadSettings().voice })

const paths = (): ReturnType<typeof voicePaths> => voicePaths(app.getPath('userData'))
const voice = new VoiceService({
  paths: paths(),
  getSettings: () => loadSettings().voice,
  getSarvamKey: () => getSecret('sarvam'),
  getGeminiKey: () => getSecret('gemini'),
  chat: (req) => buildRouter().chat(req)
})
const installing = new Set<VoiceComponentId>()
const VOICE_COMPONENTS: VoiceComponentId[] = ['whisper', 'whisper-model', 'piper', 'piper-voice']
const KEY_PROVIDERS = ['groq', 'sarvam', 'gemini'] as const

const onboardingDone = (): boolean => loadSettings().onboardingAcceptedAt !== null

function placeBottomRight(w: BrowserWindow, size: { width: number; height: number }): void {
  const wa = screen.getPrimaryDisplay().workArea
  w.setBounds({ x: wa.x + wa.width - size.width - 16, y: wa.y + wa.height - size.height, ...size })
}

function applyFloatingMode(w: BrowserWindow): void {
  w.setResizable(false)
  w.setAlwaysOnTop(true, 'screen-saver')
  w.setSkipTaskbar(true)
  placeBottomRight(w, FLOATING_SIZE)
}

function applyCallMode(w: BrowserWindow): void {
  const wa = screen.getPrimaryDisplay().workArea
  const width = Math.min(1180, wa.width - 80)
  const height = Math.min(760, wa.height - 60)
  w.setAlwaysOnTop(false)
  w.setSkipTaskbar(false)
  w.setResizable(true)
  w.setIgnoreMouseEvents(false) // the call window is a normal, fully clickable window
  w.setBounds({ x: wa.x + Math.round((wa.width - width) / 2), y: wa.y + Math.round((wa.height - height) / 2), width, height })
  w.focus()
}

function createWindow(): void {
  const done = onboardingDone()
  win = new BrowserWindow({
    ...(done ? FLOATING_SIZE : ONBOARDING_SIZE),
    show: false,
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: false,
    title: 'Saathi',
    webPreferences: {
      preload: join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  if (done) applyFloatingMode(win)
  else placeBottomRight(win, ONBOARDING_SIZE)

  win.once('ready-to-show', () => win?.show())
  win.on('closed', () => (win = null))

  // Lock the renderer down: no popups, no navigation away from our own page.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e) => e.preventDefault())

  if (isDev && process.env['ELECTRON_RENDERER_URL']) void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
}

function toggleWindow(): void {
  if (!win) return createWindow()
  if (win.isVisible()) win.hide()
  else {
    win.show()
    win.focus()
  }
}

function createTray(): void {
  const icon = nativeImage.createFromPath(join(app.getAppPath(), 'assets', 'icon.png'))
  tray = new Tray(icon)
  tray.setToolTip('Saathi')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Saathi dikhao / chhupao', click: toggleWindow },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() }
    ])
  )
  tray.on('click', toggleWindow)
}

/** Push cursor position (relative to the window) so the avatar can follow it even while click-through. */
function startCursorBroadcast(): void {
  let last = ''
  cursorTimer = setInterval(() => {
    if (!win || win.isDestroyed() || !win.isVisible()) return
    const p = screen.getCursorScreenPoint()
    const b = win.getContentBounds()
    const msg = { x: p.x - b.x, y: p.y - b.y, width: b.width, height: b.height }
    const key = `${msg.x},${msg.y},${msg.width},${msg.height}`
    if (key === last) return
    last = key
    if (!win.webContents.isDestroyed()) win.webContents.send('cursor:update', msg)
  }, 50)
}

/**
 * Microphone: only our own window may ask, only for audio, and the renderer only opens the mic
 * while the push-to-talk button is held. Everything else (camera, notifications, ...) is denied.
 */
function lockDownPermissions(): void {
  const ours = (wc: Electron.WebContents | null): boolean => wc !== null && win !== null && wc === win.webContents
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => {
    const types = (details as { mediaTypes?: string[] }).mediaTypes ?? []
    cb(ours(wc) && permission === 'media' && types.length > 0 && types.every((t) => t === 'audio'))
  })
  session.defaultSession.setPermissionCheckHandler((wc, permission, _origin, details) => {
    const t = (details as { mediaType?: string }).mediaType
    return ours(wc) && permission === 'media' && t === 'audio'
  })
}

function registerIpc(): void {
  ipcMain.handle('state:get', (): AppState => {
    const s = loadSettings()
    return { onboardingAccepted: s.onboardingAcceptedAt !== null, modelPath: s.modelPath, platform: process.platform }
  })

  ipcMain.handle('onboarding:accept', () => {
    saveSettings({ onboardingAcceptedAt: new Date().toISOString() })
    if (win) applyFloatingMode(win)
  })

  ipcMain.handle('chat:send', (_e, text: unknown) => (typeof text === 'string' && chat ? chat.send(text) : { ok: false, error: { code: 'all_failed', message: 'Invalid message' } }))

  ipcMain.on('app:open-external', (_e, url: unknown) => {
    try {
      const u = new URL(String(url))
      if (u.protocol === 'https:' && EXTERNAL_HOSTS.has(u.hostname)) void shell.openExternal(u.href)
    } catch {
      /* ignore malformed URLs */
    }
  })

  ipcMain.handle('memories:list', memoryView)
  ipcMain.handle('memories:edit', async (_e, id: unknown, text: unknown) => {
    if (typeof id === 'number' && Number.isInteger(id) && typeof text === 'string') await store?.editMemory(id, text)
    return memoryView()
  })
  ipcMain.handle('memories:delete', (_e, id: unknown) => {
    if (typeof id === 'number' && Number.isInteger(id)) store?.deleteMemory(id)
    return memoryView()
  })
  ipcMain.handle('data:delete-all', () => deleteAllData())

  ipcMain.handle('settings:get', settingsView)

  ipcMain.handle('settings:set-llm', (_e, s: LLMSettings) => {
    const order = Array.isArray(s?.providerOrder) ? s.providerOrder.filter((p, i, a) => PROVIDER_IDS.includes(p) && a.indexOf(p) === i) : []
    const clean = (v: unknown, fallback: string): string => (typeof v === 'string' && v.trim() && v.length < 100 ? v.trim() : fallback)
    const cur = loadSettings().llm
    saveSettings({ llm: { providerOrder: order, ollamaModel: clean(s?.ollamaModel, cur.ollamaModel), groqModel: clean(s?.groqModel, cur.groqModel), embedModel: clean(s?.embedModel, cur.embedModel) } })
    return settingsView()
  })

  ipcMain.handle('secrets:set', async (_e, provider: unknown, key: unknown) => {
    if (KEY_PROVIDERS.includes(provider as (typeof KEY_PROVIDERS)[number]) && typeof key === 'string' && key.trim().length > 0 && key.length < 300) {
      await setSecret(provider as string, key.trim())
      if (provider === 'gemini') {
        // A freshly added Gemini key means "use it": put it first in the TTS order.
        const cur = loadSettings().voice
        if (!cur.ttsOrder.includes('gemini')) saveSettings({ voice: { ...cur, ttsOrder: ['gemini', ...cur.ttsOrder] } })
      }
    }
    return settingsView()
  })
  ipcMain.handle('secrets:clear', (_e, provider: unknown) => {
    if (KEY_PROVIDERS.includes(provider as (typeof KEY_PROVIDERS)[number])) clearSecret(provider as string)
    return settingsView()
  })

  // ---- voice ----
  ipcMain.handle('settings:set-voice', (_e, v: VoiceSettings) => {
    const cur = loadSettings().voice
    saveSettings({
      voice: {
        speakReplies: typeof v?.speakReplies === 'boolean' ? v.speakReplies : cur.speakReplies,
        sttOrder: Array.isArray(v?.sttOrder) ? [...new Set(v.sttOrder.filter((x) => x === 'whisper' || x === 'sarvam'))] : cur.sttOrder,
        ttsOrder: Array.isArray(v?.ttsOrder) ? [...new Set(v.ttsOrder.filter((x) => x === 'gemini' || x === 'sarvam' || x === 'piper'))] : cur.ttsOrder,
        sarvamSpeaker: typeof v?.sarvamSpeaker === 'string' && /^[a-z]{2,20}$/.test(v.sarvamSpeaker) ? v.sarvamSpeaker : cur.sarvamSpeaker,
        geminiVoice: typeof v?.geminiVoice === 'string' && /^[A-Za-z]{3,24}$/.test(v.geminiVoice) ? v.geminiVoice : cur.geminiVoice,
        piperVoice: typeof v?.piperVoice === 'string' && /^[a-z]{2}_[A-Z]{2}-[a-z0-9_]+-(low|medium|high|x_low)$/.test(v.piperVoice) ? v.piperVoice : cur.piperVoice
      }
    })
    return settingsView()
  })
  ipcMain.handle('voice:status', () => ({ components: voiceStatus(paths(), loadSettings().voice.piperVoice) }))
  ipcMain.handle('voice:install', async (e, id: unknown) => {
    if (!VOICE_COMPONENTS.includes(id as VoiceComponentId) || installing.has(id as VoiceComponentId)) return { components: voiceStatus(paths(), loadSettings().voice.piperVoice) }
    const cid = id as VoiceComponentId
    installing.add(cid)
    try {
      await installComponent(cid, paths(), loadSettings().voice.piperVoice, (p) => {
        if (!e.sender.isDestroyed()) e.sender.send('voice:progress', p)
      })
    } catch {
      /* the error is delivered as a progress event */
    } finally {
      installing.delete(cid)
    }
    return { components: voiceStatus(paths(), loadSettings().voice.piperVoice) }
  })
  ipcMain.handle('voice:transcribe', (_e, pcm: unknown, sampleRate: unknown) =>
    pcm instanceof ArrayBuffer && typeof sampleRate === 'number' && sampleRate >= 8000 && sampleRate <= 96000 && pcm.byteLength < 16000 * 2 * 35
      ? voice.transcribe(pcm, sampleRate)
      : { ok: false, message: 'Awaaz samajh nahi paayi, dobara try karo.' }
  )
  ipcMain.handle('voice:speak', (_e, text: unknown, style: unknown) =>
    typeof text === 'string' && text.trim() && text.length <= 1500
      ? voice.speak(text, VOICE_STYLES.includes(style as VoiceStyle) ? (style as VoiceStyle) : 'neutral')
      : { audio: null, provider: 'none' }
  )
  ipcMain.on('window:set-mode', (_e, mode: AppMode) => {
    if (!win || !onboardingDone()) return
    if (mode === 'call') applyCallMode(win)
    else if (mode === 'floating') applyFloatingMode(win)
  })

  ipcMain.on('app:quit', () => app.quit())
  ipcMain.on('window:hide', () => win?.hide())

  ipcMain.on('window:move-by', (_e, dx: number, dy: number) => {
    if (!win || !Number.isFinite(dx) || !Number.isFinite(dy)) return
    const b = win.getBounds()
    win.setBounds({ x: Math.round(b.x + dx), y: Math.round(b.y + dy), width: b.width, height: b.height })
  })

  ipcMain.on('window:click-through', (_e, ignore: boolean) => {
    if (!win || !onboardingDone()) return // onboarding window is never click-through
    win.setIgnoreMouseEvents(Boolean(ignore), { forward: true })
  })
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (win) {
      win.show()
      win.focus()
    }
  })

  void app.whenReady().then(() => {
    lockDownPermissions()
    initMemory()
    void importPersonalSeed()
    registerIpc()
    createWindow()
    createTray()
    startCursorBroadcast()
    if (!globalShortcut.register(HOTKEY, toggleWindow)) console.warn(`Could not register hotkey ${HOTKEY}`)
  })

  app.on('will-quit', () => {
    db?.close()
    globalShortcut.unregisterAll()
    if (cursorTimer) clearInterval(cursorTimer)
  })

  // Tray app: stay alive when the window is closed/hidden.
  app.on('window-all-closed', () => {})
}
