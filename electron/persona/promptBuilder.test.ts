import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '../llm/provider'
import { buildMessages, buildSystemPrompt, timeOfDayHint } from './promptBuilder'
import { DEFAULT_PERSONA } from './types'

const at = (h: number): Date => new Date(2026, 0, 1, h, 0, 0)

describe('promptBuilder', () => {
  it('system prompt includes schema, safety rules, language and examples', () => {
    const p = buildSystemPrompt(DEFAULT_PERSONA, at(12))
    expect(p).toContain('"messages"')
    expect(p).toContain('You are an AI')
    expect(p).toContain('Hinglish')
    expect((p.match(/^User: /gm) ?? []).length).toBe(8)
    expect(p).toContain('User: hi') // spread across the whole file: first ...
    expect(p).toContain('tune mujhe ignore kiya kal') // ... and last
    expect((buildSystemPrompt(DEFAULT_PERSONA, at(12), undefined, {}, 18).match(/^User: /gm) ?? []).length).toBe(18)
  })
  it('varies by time of day', () => {
    expect(timeOfDayHint(at(8))).toContain('Subah')
    expect(timeOfDayHint(at(2))).toContain('Raat')
  })
  it('mirrors the user language mix when known', () => {
    expect(buildSystemPrompt({ ...DEFAULT_PERSONA, userHindiRatio: 0.7 }, at(12))).toContain('70% Hindi')
  })
  it('never sends full history: keeps only the last N', () => {
    const history: ChatMessage[] = Array.from({ length: 50 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `m${i}` }))
    const { messages } = buildMessages({ persona: DEFAULT_PERSONA, history, userText: 'latest', maxHistory: 10 })
    expect(messages).toHaveLength(12) // system + 10 + user
    expect(messages[1]?.content).toBe('m40')
    expect(messages.at(-1)).toEqual({ role: 'user', content: 'latest' })
  })
  it('shows examples as JSON arrays (no " | " separator for the model to copy)', () => {
    const lines = buildSystemPrompt(DEFAULT_PERSONA, at(12)).split('\n').filter((l) => l.startsWith('Saathi: '))
    expect(lines.length).toBe(8)
    for (const l of lines) expect(l).toMatch(/^Saathi: \["/)
  })
  it('reports an approximate token count', () => {
    expect(buildMessages({ persona: DEFAULT_PERSONA, history: [], userText: 'hi' }).approxTokens).toBeGreaterThan(100)
  })
})
