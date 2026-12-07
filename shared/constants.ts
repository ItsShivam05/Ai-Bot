/** Runtime constants shared by main and renderer (enums, helplines). */

export const EMOTIONS = ['happy', 'sad', 'angry', 'surprised', 'relaxed', 'neutral', 'shy', 'thinking'] as const
export type Emotion = (typeof EMOTIONS)[number]

export const GESTURES = ['none', 'wave', 'nod', 'shake_head', 'laugh', 'lean_forward', 'shy_look', 'think'] as const
export type Gesture = (typeof GESTURES)[number]

export const VOICE_STYLES = ['neutral', 'happy', 'soft', 'excited', 'sad'] as const
export type VoiceStyle = (typeof VOICE_STYLES)[number]

/** Phase 5 adds 'gemini' and 'openrouter'. */
export const PROVIDER_IDS = ['ollama', 'groq'] as const
export type ProviderId = (typeof PROVIDER_IDS)[number]

export const HELPLINES = [
  { name: 'Tele-MANAS', numbers: ['14416', '1-800-891-4416'] },
  { name: 'KIRAN', numbers: ['1800-599-0019'] }
] as const
