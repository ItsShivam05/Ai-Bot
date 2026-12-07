import { join } from 'node:path'

/** Where downloaded voice engines and models live (inside the app's data folder, never in the repo). */
export interface VoicePaths {
  root: string
  whisperDir: string
  whisperModelsDir: string
  piperDir: string
  voicesDir: string
}

export function voicePaths(userData: string): VoicePaths {
  const root = join(userData, 'voice')
  return { root, whisperDir: join(root, 'whisper'), whisperModelsDir: join(root, 'models'), piperDir: join(root, 'piper'), voicesDir: join(root, 'voices') }
}

export const WHISPER_MODEL_FILE = 'ggml-small-q5_1.bin'
export const DEFAULT_PIPER_VOICE = 'hi_IN-priyamvada-medium'
