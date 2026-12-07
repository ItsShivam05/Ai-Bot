import { z } from 'zod'
import type { ChatMessage, ChatRequest, ChatResponse } from '../llm/provider'
import { extractJson } from '../persona/parser'
import type { MemoryStore } from './MemoryStore'
import { PROFILE_KEYS } from './profile'

const SummarySchema = z.object({
  summary: z.string().max(1500).catch(''),
  facts: z
    .array(z.union([z.string(), z.object({ text: z.string(), importance: z.number().optional() })]))
    .max(10)
    .catch([]),
  profile: z.record(z.string(), z.unknown()).catch({})
})

const SYSTEM = `You maintain long-term memory for a friendly companion app. You get the previous summary and a new conversation chunk.
Return JSON only: {"summary":"updated rolling summary, English, max 600 chars","facts":[{"text":"User ... (full sentence, max 120 chars)","importance":0.0-1.0}],"profile":{"name":"","city":"","occupation":""}}
- facts: lasting things only (plans, people, preferences, worries, achievements), each a full sentence starting with "User". No small talk, no trivia, no facts about self-harm or crisis. Do NOT put name/city/job in facts; those go in profile.
- profile: include a key only if the user clearly stated it; otherwise omit it.
- Do not repeat facts already in the summary unless they changed.`

type Chat = (req: ChatRequest) => Promise<ChatResponse>

export interface SummarizerOptions {
  /** Summarize when this many messages are waiting. */
  threshold?: number
  batch?: number
}

/**
 * Every ~24 messages: fold the oldest unsummarized ones into a rolling summary plus durable facts
 * (deduplicated against existing memories by the store). Runs in the background; failures just retry later.
 */
export class Summarizer {
  private running = false
  private lastFailAt = 0

  constructor(
    private readonly store: MemoryStore,
    private readonly chat: Chat,
    private readonly opts: SummarizerOptions = {}
  ) {}

  async maybeRun(): Promise<boolean> {
    const threshold = this.opts.threshold ?? 24
    if (this.running || this.store.unsummarizedCount() < threshold) return false
    if (Date.now() - this.lastFailAt < 60_000) return false // back off after a failure
    this.running = true
    try {
      const batch = this.store.unsummarized(this.opts.batch ?? 30)
      if (!batch.length) return false
      const transcript = batch.map((m) => `${m.role === 'user' ? 'User' : 'Saathi'}: ${m.content}`).join('\n')
      const messages: ChatMessage[] = [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: `Previous summary: ${this.store.getSetting('rolling_summary') || '(none)'}\n\nNew conversation:\n${transcript}` }
      ]
      const res = await this.chat({ messages, json: true, temperature: 0.2, maxTokens: 700 })
      const parsed = SummarySchema.parse(extractJson(res.text))

      if (parsed.summary.trim()) this.store.setSetting('rolling_summary', parsed.summary.trim().slice(0, 800))
      for (const f of parsed.facts) {
        const fact = typeof f === 'string' ? { text: f, importance: 0.6 } : { text: f.text, importance: f.importance ?? 0.6 }
        await this.store.addMemory(fact.text, fact.importance)
      }
      for (const key of PROFILE_KEYS) {
        const v = parsed.profile[key]
        if (typeof v === 'string' && v.trim() && v.length <= 80) this.store.setProfile(key, v.trim())
      }
      this.store.markSummarized(batch[batch.length - 1]!.id)
      return true
    } catch {
      this.lastFailAt = Date.now()
      return false
    } finally {
      this.running = false
    }
  }
}
