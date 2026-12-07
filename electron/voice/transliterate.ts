import { z } from 'zod'
import type { ChatRequest, ChatResponse } from '../llm/provider'
import { extractJson } from '../persona/parser'

/**
 * TTS engines read Devanagari far better than Roman Hinglish ("write Indic words in native script",
 * per Sarvam's docs). This converts a reply with one tiny, cached LLM call.
 *  - 'mixed': Hindi words in Devanagari, English words stay Latin (Sarvam handles code-mixing)
 *  - 'full':  everything Devanagari, English words phonetically (Piper's Hindi voices)
 */
export type TranslitMode = 'mixed' | 'full'

type Chat = (req: ChatRequest) => Promise<ChatResponse>

const Schema = z.object({ text: z.string().min(1).max(1500) })

const SYSTEM = (mode: TranslitMode): string =>
  `You convert Roman-script Hinglish text into Hindi for a text-to-speech engine.
${mode === 'mixed' ? 'Write Hindi words in Devanagari and keep English words in English (Latin) letters.' : 'Write EVERYTHING in Devanagari; write English words phonetically in Devanagari.'}
Keep the meaning, punctuation and sentence order exactly. Do not translate, add or remove anything. Remove emojis.
Reply with JSON only: {"text":"..."}`

const MAX_CACHE = 300

export class Transliterator {
  private cache = new Map<string, string>()
  constructor(private readonly chat: Chat) {}

  /** Never throws: on any failure returns the original text (the engine will still speak it). */
  async convert(text: string, mode: TranslitMode): Promise<string> {
    const clean = stripEmoji(text)
    if (!clean) return ''
    if (!/[A-Za-z]/.test(clean)) return clean // already Devanagari/numbers only
    const key = `${mode}|${clean}`
    const hit = this.cache.get(key)
    if (hit !== undefined) return hit
    try {
      const res = await this.chat({
        messages: [
          { role: 'system', content: SYSTEM(mode) },
          { role: 'user', content: clean }
        ],
        json: true,
        temperature: 0,
        maxTokens: 300
      })
      const out = Schema.parse(extractJson(res.text)).text.trim()
      if (this.cache.size >= MAX_CACHE) this.cache.delete(this.cache.keys().next().value!)
      this.cache.set(key, out)
      return out
    } catch {
      return clean
    }
  }
}

/** Emojis and symbols make TTS engines stumble or spell them out. */
export function stripEmoji(text: string): string {
  return text
    .replace(/[\p{Extended_Pictographic}\u200d\ufe0f]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
}
