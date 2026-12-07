/** Types shared by main, preload and renderer (runtime constants live in constants.ts). */
import type { Emotion, Gesture, ProviderId, VoiceStyle } from './constants'

export type AppMode = 'floating' | 'call'

export type SttProviderId = 'whisper' | 'sarvam'
export type TtsProviderId = 'gemini' | 'sarvam' | 'piper'

export interface VoiceSettings {
  /** Speak her replies aloud. */
  speakReplies: boolean
  sttOrder: SttProviderId[]
  /** Browser speechSynthesis is always the last resort, handled in the renderer. */
  ttsOrder: TtsProviderId[]
  /** Sarvam Bulbul v3 speaker name, e.g. "priya". */
  sarvamSpeaker: string
  /** Gemini prebuilt voice name, e.g. "Leda". */
  geminiVoice: string
  /** Piper voice file stem, e.g. "hi_IN-priyamvada-medium". */
  piperVoice: string
}

export type VoiceComponentId = 'whisper' | 'whisper-model' | 'piper' | 'piper-voice'

export interface VoiceComponentStatus {
  id: VoiceComponentId
  label: string
  sizeMB: number
  installed: boolean
}

export interface VoiceStatus {
  components: VoiceComponentStatus[]
}

export interface VoiceProgress {
  id: VoiceComponentId
  stage: 'download' | 'extract' | 'done' | 'error'
  received: number
  total: number
  error?: string
}

export type TranscribeResult = { ok: true; text: string; provider: string } | { ok: false; message: string }

/** audio === null means no engine could speak: the renderer falls back to the browser voice. */
export interface SpeakResult {
  audio: ArrayBuffer | null
  provider: string
}

export interface AppState {
  onboardingAccepted: boolean
  /** Path of the VRM, relative to the renderer root (assets/ is served at "/"). */
  modelPath: string
  platform: string
}

/** Cursor position in window-content coordinates (DIPs), pushed from main at ~20 Hz. */
export interface CursorUpdate {
  x: number
  y: number
  width: number
  height: number
}

export interface ChatReply {
  messages: string[]
  emotion: Emotion
  intensity: number
  gesture: Gesture
  voiceStyle: VoiceStyle
  /** 0-3 short tappable answers to what she just asked. */
  quickReplies: string[]
  memoryCandidates: string[]
  /** true => UI must show helplines; reply is in calm, non-roleplay tone. */
  crisis: boolean
  provider: string
}

export interface ChatError {
  code: 'no_provider' | 'all_failed'
  /** Friendly Hinglish text, safe to show. */
  message: string
  helpUrl?: string
  helpLabel?: string
}

export type ChatResult = { ok: true; reply: ChatReply } | { ok: false; error: ChatError }

export interface LLMSettings {
  /** Providers to try, in order. Omitted providers are disabled. */
  providerOrder: ProviderId[]
  ollamaModel: string
  groqModel: string
  /** Ollama embedding model for memory search (falls back to in-process transformers.js). */
  embedModel: string
}

export interface SettingsView {
  llm: LLMSettings
  /** Whether an API key is stored. Keys are never sent back to the renderer. */
  hasKey: Record<'groq' | 'sarvam' | 'gemini', boolean>
  voice: VoiceSettings
}

export interface MemoryItem {
  id: number
  text: string
  importance: number
  createdAt: number
  /** fact | identity | preference | goal | project | episode | trait (inferred guess) */
  kind: string
  source: string
  asOf: string | null
}

export interface MemoryView {
  memories: MemoryItem[]
  profile: Record<string, string>
  /** Estimated share of Hindi in the user's messages, 0..1 (null = not enough data yet). */
  hindiRatio: number | null
  mood: { value: number; reason: string } | null
  summary: string
  /** Always-on facts from the personal seed file. */
  core: string[]
}

export interface SaathiApi {
  getState(): Promise<AppState>
  acceptOnboarding(): Promise<void>
  quit(): void
  hideWindow(): void
  /** Move the window by a delta in DIPs (used for dragging the character). */
  moveWindowBy(dx: number, dy: number): void
  /** true = clicks pass through to apps underneath. */
  setClickThrough(ignore: boolean): void
  onCursor(cb: (c: CursorUpdate) => void): () => void

  sendChat(text: string): Promise<ChatResult>
  openExternal(url: string): void
  getSettings(): Promise<SettingsView>
  setLlmSettings(s: LLMSettings): Promise<SettingsView>
  setApiKey(provider: 'groq' | 'sarvam' | 'gemini', key: string): Promise<SettingsView>
  clearApiKey(provider: 'groq' | 'sarvam' | 'gemini'): Promise<SettingsView>

  // voice
  setVoiceSettings(v: VoiceSettings): Promise<SettingsView>
  getVoiceStatus(): Promise<VoiceStatus>
  installVoice(id: VoiceComponentId): Promise<VoiceStatus>
  onVoiceProgress(cb: (p: VoiceProgress) => void): () => void
  /** 16-bit mono PCM captured during push-to-talk. */
  transcribe(pcm: ArrayBuffer, sampleRate: number): Promise<TranscribeResult>
  speak(text: string, style: VoiceStyle): Promise<SpeakResult>
  setMode(mode: AppMode): void

  listMemories(): Promise<MemoryView>
  deleteMemory(id: number): Promise<MemoryView>
  /** Correct a memory's text. */
  editMemory(id: number, text: string): Promise<MemoryView>
  /** Wipes DB, API keys and settings, then restarts/quits the app. */
  deleteAllData(): Promise<void>
}
