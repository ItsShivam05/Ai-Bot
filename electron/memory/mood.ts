/**
 * Mood: a single value in [MIN, MAX] that always drifts back to BASELINE (half-life 8 h),
 * so a rude moment fades by itself and she warms up quickly after an apology.
 * Mood only changes tone (see moodHint); it must never be used to guilt-trip.
 */
export interface Mood {
  value: number
  reason: string
  updatedAt: number
}

export const BASELINE = 0.2
export const MIN_MOOD = -0.6
export const MAX_MOOD = 1
export const HALF_LIFE_H = 8

const clamp = (v: number): number => Math.min(MAX_MOOD, Math.max(MIN_MOOD, v))

export function decayMood(m: Mood | null, nowMs: number): Mood {
  if (!m) return { value: BASELINE, reason: '', updatedAt: nowMs }
  const hours = Math.max(0, (nowMs - m.updatedAt) / 3_600_000)
  const value = BASELINE + (m.value - BASELINE) * Math.pow(0.5, hours / HALF_LIFE_H)
  return { value, reason: Math.abs(value - BASELINE) < 0.05 ? '' : m.reason, updatedAt: nowMs }
}

export type Tone = 'rude' | 'apology' | 'kind' | 'neutral'

const APOLOGY = /\b(sorry|maaf|maafi|my bad|galti ho gayi|galti meri|i apologi[sz]e|apologi[sz]e)\b/i
const RUDE =
  /\b(shut up|stupid|idiot|useless|dumb|hate you|stfu|bewakoof|bewaqoof|pagal|chup (kar|reh|ho)|bakwas|nikal ja|get lost|tu bekaar|tum bekaar|sala|saala|kamina|kameena)\b/i
const KIND = /\b(thanks|thank you|thankyou|shukriya|dhanyavaad|dhanyawad|love you|miss you|you'?re (the )?best|tu best|tum best)\b/i

/** Cheap keyword tone check (no LLM call). Apology wins over rudeness ("sorry I called you stupid"). */
export function classifyTone(text: string): Tone {
  if (APOLOGY.test(text)) return 'apology'
  if (RUDE.test(text)) return 'rude'
  if (KIND.test(text)) return 'kind'
  return 'neutral'
}

export function applyTone(m: Mood, tone: Tone, nowMs: number): Mood {
  switch (tone) {
    case 'rude':
      return { value: clamp(m.value - 0.35), reason: 'user was rude', updatedAt: nowMs }
    case 'apology':
      return { value: clamp(Math.max(m.value, BASELINE) + 0.3), reason: 'user apologised', updatedAt: nowMs }
    case 'kind':
      return { value: clamp(m.value + 0.08), reason: 'user was kind', updatedAt: nowMs }
    default:
      return m
  }
}

/** One line for the system prompt, or null when mood is near baseline. */
export function moodHint(value: number): string | null {
  if (value < 0) {
    return 'Mood: thodi quiet aur distant ho (short replies). Kabhi taana mat maaro, guilt mat do, apni naraazgi ya user ke jaane/gayab hone ka zikr mat karo. Agar user sorry bole to dil se maaf karke warm ho jao.'
  }
  if (value > 0.65) return 'Mood: aaj tum extra khush aur energetic ho.'
  return null
}
