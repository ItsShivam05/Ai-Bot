import { execFile } from 'node:child_process'
import { createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import type { VoiceComponentId, VoiceComponentStatus, VoiceProgress } from '../../shared/types'
import { DEFAULT_PIPER_VOICE, WHISPER_MODEL_FILE, type VoicePaths } from './paths'

const run = promisify(execFile)

/** Finds a file by name inside a directory tree (zips nest their binaries differently between releases). */
export function findFile(dir: string, name: string): string | null {
  if (!existsSync(dir)) return null
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name)
    if (entry.isFile() && entry.name.toLowerCase() === name.toLowerCase()) return p
    if (entry.isDirectory()) {
      const hit = findFile(p, name)
      if (hit) return hit
    }
  }
  return null
}

export const whisperExe = (p: VoicePaths): string | null => findFile(p.whisperDir, 'whisper-cli.exe')
export const whisperModel = (p: VoicePaths): string => join(p.whisperModelsDir, WHISPER_MODEL_FILE)
export const piperExe = (p: VoicePaths): string | null => findFile(p.piperDir, 'piper.exe')
export const piperVoiceFile = (p: VoicePaths, voice: string): string => join(p.voicesDir, `${voice}.onnx`)

/** Only these hosts may be contacted by the installer. */
const ALLOWED_HOSTS = new Set(['api.github.com', 'github.com', 'huggingface.co', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com', 'cdn-lfs.huggingface.co', 'cas-bridge.xethub.hf.co', 'cdn-lfs-us-1.hf.co'])

interface Component {
  label: string
  sizeMB: number
  installed(p: VoicePaths): boolean
  install(p: VoicePaths, progress: (stage: ProgressStage, received: number, total: number) => void): Promise<void>
}
type ProgressStage = VoiceProgress['stage']

async function download(url: string, dest: string, progress: (received: number, total: number) => void): Promise<void> {
  if (!ALLOWED_HOSTS.has(new URL(url).hostname)) throw new Error(`Blocked download host: ${new URL(url).hostname}`)
  mkdirSync(join(dest, '..'), { recursive: true })
  const res = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': 'saathi-app' } })
  if (!res.ok || !res.body) throw new Error(`Download failed: HTTP ${res.status}`)
  const total = Number(res.headers.get('content-length')) || 0
  let received = 0
  let last = 0
  const part = `${dest}.part`
  const counter = new Readable({ read() {} })
  const reader = res.body.getReader()
  void (async () => {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return counter.push(null)
      received += value.length
      if (Date.now() - last > 200) {
        last = Date.now()
        progress(received, total)
      }
      counter.push(Buffer.from(value))
    }
  })().catch((e) => counter.destroy(e as Error))
  await pipeline(counter, createWriteStream(part))
  if (statSync(part).size === 0) throw new Error('Downloaded file is empty')
  renameSync(part, dest)
  progress(received, total)
}

/**
 * Windows 10+ ships bsdtar (System32	ar.exe), which extracts .zip. Called by full path on purpose:
 * a GNU tar earlier on PATH (e.g. from Git for Windows) reads "C:" as a remote host and fails.
 */
async function unzip(zip: string, into: string): Promise<void> {
  mkdirSync(into, { recursive: true })
  const tar = join(process.env['SystemRoot'] ?? 'C:\Windows', 'System32', 'tar.exe')
  await run(tar, ['-xf', zip, '-C', into], { windowsHide: true })
}

async function latestWhisperZipUrl(): Promise<string> {
  // The newest tag (v1.9.x) has no binaries; they live on the build-numbered releases. Take the first that has one.
  const res = await fetch('https://api.github.com/repos/ggml-org/whisper.cpp/releases?per_page=20', { headers: { 'User-Agent': 'saathi-app' } })
  if (!res.ok) throw new Error(`GitHub API HTTP ${res.status}`)
  const releases = (await res.json()) as { assets: { name: string; browser_download_url: string }[] }[]
  for (const r of releases) {
    const a = r.assets.find((x) => x.name === 'whisper-bin-x64.zip')
    if (a) return a.browser_download_url
  }
  throw new Error('No whisper.cpp Windows binary found in recent releases')
}

const PIPER_ZIP = 'https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_windows_amd64.zip'
const HF_VOICES = 'https://huggingface.co/rhasspy/piper-voices/resolve/main'

/** hi_IN-priyamvada-medium -> hi/hi_IN/priyamvada/medium */
export function piperVoiceUrls(voice: string): { onnx: string; json: string } {
  const m = /^([a-z]{2})_([A-Z]{2})-([a-z0-9_]+)-(low|medium|high|x_low)$/.exec(voice)
  if (!m) throw new Error(`Invalid Piper voice name: ${voice}`)
  const base = `${HF_VOICES}/${m[1]}/${m[1]}_${m[2]}/${m[3]}/${m[4]}/${voice}`
  return { onnx: `${base}.onnx`, json: `${base}.onnx.json` }
}

export function components(piperVoice: string = DEFAULT_PIPER_VOICE): Record<VoiceComponentId, Component> {
  return {
    whisper: {
      label: 'whisper.cpp (speech-to-text engine)',
      sizeMB: 5,
      installed: (p) => whisperExe(p) !== null,
      async install(p, progress) {
        const zip = join(p.root, 'dl', 'whisper-bin-x64.zip')
        await download(await latestWhisperZipUrl(), zip, (r, t) => progress('download', r, t))
        progress('extract', 0, 0)
        rmSync(p.whisperDir, { recursive: true, force: true })
        await unzip(zip, p.whisperDir)
        rmSync(zip, { force: true })
        if (!whisperExe(p)) throw new Error('whisper-cli.exe not found after extraction')
      }
    },
    'whisper-model': {
      label: 'Whisper "small" model (Hindi + English)',
      sizeMB: 190,
      installed: (p) => existsSync(whisperModel(p)),
      install: (p, progress) =>
        download(`https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${WHISPER_MODEL_FILE}`, whisperModel(p), (r, t) => progress('download', r, t))
    },
    piper: {
      label: 'Piper (offline text-to-speech engine)',
      sizeMB: 22,
      installed: (p) => piperExe(p) !== null,
      async install(p, progress) {
        const zip = join(p.root, 'dl', 'piper.zip')
        await download(PIPER_ZIP, zip, (r, t) => progress('download', r, t))
        progress('extract', 0, 0)
        rmSync(p.piperDir, { recursive: true, force: true })
        await unzip(zip, p.piperDir)
        rmSync(zip, { force: true })
        if (!piperExe(p)) throw new Error('piper.exe not found after extraction')
      }
    },
    'piper-voice': {
      label: `Piper voice ${piperVoice} (Hindi)`,
      sizeMB: 64,
      installed: (p) => existsSync(piperVoiceFile(p, piperVoice)) && existsSync(`${piperVoiceFile(p, piperVoice)}.json`),
      async install(p, progress) {
        const u = piperVoiceUrls(piperVoice)
        await download(u.json, `${piperVoiceFile(p, piperVoice)}.json`, () => undefined)
        await download(u.onnx, piperVoiceFile(p, piperVoice), (r, t) => progress('download', r, t))
      }
    }
  }
}

export function voiceStatus(p: VoicePaths, piperVoice?: string): VoiceComponentStatus[] {
  return (Object.entries(components(piperVoice)) as [VoiceComponentId, Component][]).map(([id, c]) => ({
    id,
    label: c.label,
    sizeMB: c.sizeMB,
    installed: c.installed(p)
  }))
}

export async function installComponent(
  id: VoiceComponentId,
  p: VoicePaths,
  piperVoice: string | undefined,
  onProgress: (v: VoiceProgress) => void
): Promise<void> {
  const c = components(piperVoice)[id]
  if (!c) throw new Error(`Unknown component: ${id}`)
  try {
    await c.install(p, (stage, received, total) => onProgress({ id, stage, received, total }))
    onProgress({ id, stage: 'done', received: 1, total: 1 })
  } catch (e) {
    onProgress({ id, stage: 'error', received: 0, total: 0, error: e instanceof Error ? e.message : String(e) })
    throw e
  }
}
