import { app } from 'electron'
import { join } from 'node:path'
import type { LLMSettings, VoiceSettings } from '../shared/types'
import { DEFAULT_PIPER_VOICE } from './voice/paths'
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'

/**
 * Tiny JSON settings store for Phase 1. Phase 3 moves settings into SQLite.
 * Never put secrets here (API keys will go through safeStorage).
 */
export interface Settings {
  onboardingAcceptedAt: string | null
  modelPath: string
  llm: LLMSettings
  voice: VoiceSettings
}

const DEFAULTS: Settings = { onboardingAcceptedAt: null, modelPath: 'characters/elf',
  llm: { providerOrder: ['ollama', 'groq'], ollamaModel: 'gemma3:4b', groqModel: 'openai/gpt-oss-120b', embedModel: 'nomic-embed-text' },
  voice: { speakReplies: false, sttOrder: ['whisper', 'sarvam'], ttsOrder: ['gemini', 'sarvam', 'piper'], sarvamSpeaker: 'priya', geminiVoice: 'Leda', piperVoice: DEFAULT_PIPER_VOICE }
}

const file = (): string => join(app.getPath('userData'), 'settings.json')

export function loadSettings(): Settings {
  try {
    const saved = JSON.parse(readFileSync(file(), 'utf8')) as Partial<Settings>
    // Older installs saved the placeholder VRM path; the avatar is now the 3D elf folder.
    const modelPath = saved.modelPath && !saved.modelPath.endsWith('.vrm') ? saved.modelPath : DEFAULTS.modelPath
    return { ...DEFAULTS, ...saved, modelPath, llm: { ...DEFAULTS.llm, ...saved.llm }, voice: { ...DEFAULTS.voice, ...saved.voice } }
  } catch {
    return { ...DEFAULTS }
  }
}

export function saveSettings(patch: Partial<Settings>): Settings {
  const next = { ...loadSettings(), ...patch }
  mkdirSync(app.getPath('userData'), { recursive: true })
  writeFileSync(file(), JSON.stringify(next, null, 2))
  return next
}

export function wipeSettings(): void {
  rmSync(file(), { force: true })
}
