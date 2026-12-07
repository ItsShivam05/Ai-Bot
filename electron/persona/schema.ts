import { z } from 'zod'
import { EMOTIONS, GESTURES, VOICE_STYLES } from '../../shared/constants'

const lower = (v: unknown): unknown => (typeof v === 'string' ? v.trim().toLowerCase() : v)
const clamp01 = (v: unknown): unknown => {
  const n = typeof v === 'string' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : n
}

/**
 * `messages` is strict (invalid => repair/retry). The cosmetic fields fall back to
 * safe defaults, because a wrong emotion label shouldn't cost a whole extra LLM call.
 */
export const ReplySchema = z.object({
  messages: z.preprocess(
    // Small models sometimes put several texts in one string separated by " | ".
    (v) => (typeof v === 'string' ? [v] : v),
    z.array(z.string().trim().min(1).max(500)).min(1).max(5)
  ),
  emotion: z.preprocess(lower, z.enum(EMOTIONS)).catch('neutral'),
  intensity: z.preprocess(clamp01, z.number().min(0).max(1)).catch(0.5),
  gesture: z.preprocess(lower, z.enum(GESTURES)).catch('none'),
  voice_style: z.preprocess(lower, z.enum(VOICE_STYLES)).catch('neutral'),
  quick_replies: z.array(z.string().trim().min(1).max(40)).max(3).catch([]),
  memory_candidates: z.array(z.string().trim().min(1).max(200)).max(5).catch([])
})

/** Split any " | "-joined strings into separate messages. */
export const splitMessages = (msgs: string[]): string[] => msgs.flatMap((m) => m.split(/\s+\|\s+/)).map((m) => m.trim()).filter(Boolean)

export type ParsedReply = z.infer<typeof ReplySchema>

export const CrisisClassSchema = z.object({ crisis: z.boolean() })
