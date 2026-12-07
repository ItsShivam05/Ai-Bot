import type { ChatResult } from '../../shared/types'
import type { ChatMessage } from '../llm/provider'
import { AllProvidersFailedError } from '../llm/router'
import type { LLMRouter } from '../llm/router'
import { toChatError } from '../llm/friendlyError'
import { hindiRatio, updateRatio } from '../memory/langMix'
import type { MemoryStore } from '../memory/MemoryStore'
import { applyTone, classifyTone, decayMood, moodHint, type Mood } from '../memory/mood'
import { extractProfile } from '../memory/profile'
import { Summarizer } from '../memory/summarizer'
import { parseOrRepair } from '../persona/parser'
import { buildMessages } from '../persona/promptBuilder'
import type { PersonaConfig } from '../persona/types'
import { detectCrisis } from '../safety/crisis'
import { CRISIS_MESSAGES } from '../safety/crisisFallback'
import { EXPLICIT_DEFLECTION, hasExplicit } from '../safety/explicit'

export interface ChatServiceDeps {
  getRouter: () => LLMRouter
  getPersona: () => PersonaConfig
  /** Used only for friendly "pull this model" hints. */
  getOllamaModel: () => string
  store: MemoryStore
  now?: () => Date
  /** Dev-mode token logging; pass undefined in production. */
  devLog?: (line: string) => void
}

function readJsonArray(raw: string | undefined): string[] {
  try {
    const v: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

interface Learned {
  profile: Record<string, string>
  mood: Mood
}

const HISTORY_TURNS = 12
const MEMORY_TOP_K = 5

/**
 * One turn: crisis check -> learn (profile, language mix, mood) -> retrieve memories -> prompt ->
 * LLM (with fallback) -> zod parse/repair -> explicit-content check -> persist -> background summarise.
 * Prompt = persona + profile + top-k memories + rolling summary + last 12 messages (never full history).
 */
export class ChatService {
  private readonly summarizer: Summarizer

  constructor(private readonly deps: ChatServiceDeps) {
    this.summarizer = new Summarizer(deps.store, (r) => deps.getRouter().chat(r))
  }

  async send(userText: string): Promise<ChatResult> {
    const text = userText.trim().slice(0, 2000)
    if (!text) return { ok: false, error: { code: 'all_failed', message: 'Kuch likho to sahi 🙂' } }

    const router = this.deps.getRouter()
    const { store } = this.deps
    const nowDate = this.deps.now?.() ?? new Date()
    try {
      // Hard keywords never touch the LLM; soft ones get a classifier call that fails safe (= crisis).
      if (await detectCrisis(text, (r) => router.chat(r))) {
        // Fixed, curated reply: not generated, NOT stored (messages, memories, mood), nothing logged.
        return {
          ok: true,
          reply: { messages: CRISIS_MESSAGES, emotion: 'sad', intensity: 0.4, gesture: 'none', voiceStyle: 'soft', quickReplies: [], memoryCandidates: [], crisis: true, provider: 'none' }
        }
      }

      // Computed now (so this very message shapes the reply) but only saved after a successful reply,
      // so a failed/retried turn never double-applies a rude message or a profile update.
      const learned = this.learnFromUser(text, nowDate.getTime())
      const profile = learned.profile
      const ratio = profile['hindi_ratio'] !== undefined ? Number(profile['hindi_ratio']) : undefined
      const mood = learned.mood
      const hits = await store.search(text, MEMORY_TOP_K).catch(() => [])

      const { messages, approxTokens } = buildMessages({
        persona: { ...this.deps.getPersona(), userHindiRatio: Number.isFinite(ratio) ? ratio : undefined },
        history: store.recentMessages(HISTORY_TURNS),
        userText: text,
        now: nowDate,
        profile,
        memories: hits.map((h) => (h.asOf ? `${h.text} (as of ${h.asOf})` : h.text)),
        core: readJsonArray(store.getSetting('core_facts')),
        guidance: readJsonArray(store.getSetting('guidance')),
        summary: store.getSetting('rolling_summary'),
        moodHint: moodHint(mood.value)
      })
      this.deps.devLog?.(`[tokens] ~${approxTokens} prompt tokens, ${messages.length} messages, ${hits.length} memories`)

      const res = await router.chat({ messages, json: true, maxTokens: 700 })
      this.deps.devLog?.(`[tokens] ${res.provider}/${res.model} prompt=${res.promptTokens ?? '?'} completion=${res.completionTokens ?? '?'}`)

      let parsed
      try {
        parsed = await parseOrRepair(res.text, async (bad, error) => {
          const fix: ChatMessage[] = [
            ...messages,
            { role: 'assistant', content: bad },
            {
              role: 'user',
              content: `Tumhara output valid nahi tha (${error}). Sirf ek valid JSON object bhejo: {"messages":[...],"emotion":"...","intensity":0.5,"gesture":"none","voice_style":"neutral","quick_replies":[],"memory_candidates":[]}`
            }
          ]
          return (await router.chat({ messages: fix, json: true })).text
        })
      } catch (e) {
        if (e instanceof AllProvidersFailedError) throw e
        return { ok: false, error: { code: 'all_failed', message: 'Mujhe samajh nahi aaya kya likhna hai, ek baar phir bolo?' } }
      }

      let msgs = parsed.messages
      let emotion = parsed.emotion
      let gesture = parsed.gesture
      const blocked = hasExplicit(msgs)
      if (blocked) {
        msgs = EXPLICIT_DEFLECTION
        emotion = 'shy'
        gesture = 'none'
      }

      this.commitLearned(learned)
      store.addMessage('user', text)
      store.addMessage('assistant', msgs.join(' '))
      if (!blocked) void this.afterTurn(parsed.memory_candidates)

      return {
        ok: true,
        reply: {
          messages: msgs,
          emotion,
          intensity: parsed.intensity,
          gesture,
          voiceStyle: parsed.voice_style,
          quickReplies: parsed.quick_replies,
          memoryCandidates: parsed.memory_candidates,
          crisis: false,
          provider: res.provider
        }
      }
    } catch (e) {
      if (e instanceof AllProvidersFailedError) {
        this.deps.devLog?.(`[llm] all providers failed: ${e.errors.map((x) => `${x.provider}/${x.kind}: ${x.message}`).join(' | ')}`)
        return { ok: false, error: toChatError(e, this.deps.getOllamaModel()) }
      }
      return { ok: false, error: { code: 'all_failed', message: 'Kuch gadbad ho gayi. Thodi der baad try karo.' } }
    }
  }

  /** Profile (name), language mix and mood implied by the user's message. Cheap, no LLM, nothing is saved yet. */
  private learnFromUser(text: string, nowMs: number): Learned {
    const { store } = this.deps
    const profile = { ...store.getProfile(), ...extractProfile(text) }

    const sample = hindiRatio(text)
    if (sample !== null) {
      const prev = profile['hindi_ratio']
      profile['hindi_ratio'] = updateRatio(prev === undefined ? undefined : Number(prev), sample).toFixed(3)
    }

    const mood = applyTone(decayMood(store.getMood(), nowMs), classifyTone(text), nowMs)
    return { profile, mood }
  }

  private commitLearned(l: Learned): void {
    const { store } = this.deps
    const saved = store.getProfile()
    for (const [k, v] of Object.entries(l.profile)) if (saved[k] !== v) store.setProfile(k, v)
    store.setMood(l.mood)
  }

  /** Background work after replying: save memory candidates, then summarise if enough has piled up. */
  private async afterTurn(candidates: string[]): Promise<void> {
    try {
      for (const c of candidates) await this.deps.store.addMemory(c, 0.5)
      await this.summarizer.maybeRun()
    } catch {
      /* memory is best-effort and must never affect chat */
    }
  }
}
