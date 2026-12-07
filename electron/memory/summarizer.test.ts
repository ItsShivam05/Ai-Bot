import { describe, expect, it, vi } from 'vitest'
import { Summarizer } from './summarizer'
import { makeStore } from './testUtils'

const reply = (o: object) => vi.fn().mockResolvedValue({ text: JSON.stringify(o), provider: 'f', model: 'm' })
const fill = (s: ReturnType<typeof makeStore>, n: number): void => {
  for (let i = 0; i < n; i++) s.addMessage(i % 2 ? 'assistant' : 'user', `message ${i}`)
}

describe('Summarizer', () => {
  it('does nothing below the threshold', async () => {
    const s = makeStore()
    fill(s, 10)
    const chat = reply({})
    expect(await new Summarizer(s, chat).maybeRun()).toBe(false)
    expect(chat).not.toHaveBeenCalled()
  })

  it('summarises, stores facts + profile, and marks messages', async () => {
    const s = makeStore()
    fill(s, 26)
    const chat = reply({
      summary: 'User is job hunting in Pune.',
      facts: [{ text: 'User has a Juspay interview on Monday', importance: 0.9 }, 'User supports CSK in the IPL'],
      profile: { city: 'Pune', hacker: 'x' }
    })
    expect(await new Summarizer(s, chat).maybeRun()).toBe(true)
    expect(s.getSetting('rolling_summary')).toContain('Pune')
    expect(s.listMemories()).toHaveLength(2)
    expect(s.getProfile()).toEqual({ city: 'Pune' }) // unknown keys ignored
    expect(s.unsummarizedCount()).toBe(0)
  })

  it('deduplicates facts against existing memories', async () => {
    const s = makeStore()
    await s.addMemory('User has a Juspay interview on Monday')
    fill(s, 24)
    await new Summarizer(s, reply({ summary: 's', facts: ['User has a Juspay interview on Monday'] })).maybeRun()
    expect(s.listMemories()).toHaveLength(1)
  })

  it('leaves messages unsummarized when the LLM fails, then backs off', async () => {
    const s = makeStore()
    fill(s, 26)
    const chat = vi.fn().mockRejectedValue(new Error('down'))
    const sum = new Summarizer(s, chat)
    expect(await sum.maybeRun()).toBe(false)
    expect(s.unsummarizedCount()).toBe(26)
    await sum.maybeRun()
    expect(chat).toHaveBeenCalledTimes(1) // backoff
  })
})
