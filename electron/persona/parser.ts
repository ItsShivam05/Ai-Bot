import { ReplySchema, splitMessages, type ParsedReply } from './schema'

/** Pull the first JSON object out of model output (handles ```json fences and chatter). */
export function extractJson(raw: string): unknown {
  const text = raw.replace(/```(?:json)?/gi, '').trim()
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start === -1 || end <= start) throw new Error('No JSON object found')
  return JSON.parse(text.slice(start, end + 1))
}

export type ParseOutcome = { ok: true; reply: ParsedReply } | { ok: false; error: string }

export function parseReply(raw: string): ParseOutcome {
  let json: unknown
  try {
    json = extractJson(raw)
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Invalid JSON' }
  }
  const r = ReplySchema.safeParse(json)
  if (r.success) return { ok: true, reply: { ...r.data, messages: splitMessages(r.data.messages).slice(0, 5) } }
  return { ok: false, error: r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') }
}

/**
 * Parse, and on failure ask the model once to repair its output. If that also fails
 * but the text is usable prose, fall back to a single neutral message instead of an error.
 */
export async function parseOrRepair(
  raw: string,
  repair: (badOutput: string, error: string) => Promise<string>
): Promise<ParsedReply> {
  const first = parseReply(raw)
  if (first.ok) return first.reply

  try {
    const second = parseReply(await repair(raw, first.error))
    if (second.ok) return second.reply
  } catch {
    // repair call failed: fall through to the plain-text fallback
  }

  const prose = raw.replace(/```(?:json)?/gi, '').trim()
  if (prose && !prose.startsWith('{') && prose.length <= 500) {
    const { messages, quickReplies } = salvageProse(prose)
    if (messages.length) {
      return { messages: messages.slice(0, 5), emotion: 'neutral', intensity: 0.5, gesture: 'none', voice_style: 'neutral', quick_replies: quickReplies, memory_candidates: [] }
    }
  }
  throw new Error('Unparseable model output')
}

const FIELD_LINE = /^\s*"?(messages|emotion|intensity|gesture|voice_style|quick_replies|memory_candidates)"?\s*:\s*(.*)$/i

/** Plain-text fallback: drop leaked schema lines (e.g. `quick_replies: [...]`) but keep their quick replies. */
export function salvageProse(prose: string): { messages: string[]; quickReplies: string[] } {
  const messages: string[] = []
  let quickReplies: string[] = []
  for (const line of prose.split('\n')) {
    const field = FIELD_LINE.exec(line)
    if (!field) {
      const t = line.trim()
      if (t) messages.push(t)
      continue
    }
    if (field[1]!.toLowerCase() === 'quick_replies') {
      const items = [...field[2]!.matchAll(/["“”]([^"“”]{1,40})["“”]/g)].map((m) => m[1]!.trim())
      quickReplies = items.slice(0, 3)
    }
  }
  return { messages, quickReplies }
}
