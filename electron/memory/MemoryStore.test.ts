import { describe, expect, it } from 'vitest'
import type { Embedder } from './embeddings'
import { FakeEmbedder, makeStore } from './testUtils'

describe('MemoryStore: messages', () => {
  it('returns only the last N messages, oldest first', () => {
    const s = makeStore()
    for (let i = 0; i < 30; i++) s.addMessage(i % 2 ? 'assistant' : 'user', `m${i}`)
    const r = s.recentMessages(12)
    expect(r).toHaveLength(12)
    expect(r[0]?.content).toBe('m18')
    expect(r.at(-1)?.content).toBe('m29')
  })
  it('tracks unsummarized messages', () => {
    const s = makeStore()
    for (let i = 0; i < 5; i++) s.addMessage('user', `m${i}`)
    expect(s.unsummarizedCount()).toBe(5)
    s.markSummarized(s.unsummarized(3)[2]!.id)
    expect(s.unsummarizedCount()).toBe(2)
  })
})

describe('MemoryStore: memories', () => {
  it('adds, lists and deletes', async () => {
    const s = makeStore()
    const r = await s.addMemory('User has a Juspay interview on Monday')
    expect(r.status).toBe('added')
    expect(s.listMemories()).toHaveLength(1)
    s.deleteMemory(r.id!)
    expect(s.listMemories()).toHaveLength(0)
  })
  it('skips junk (too short / single token)', async () => {
    const s = makeStore()
    expect((await s.addMemory('user_name')).status).toBe('skipped')
    expect((await s.addMemory('hi')).status).toBe('skipped')
  })
  it('dedupes exact and near-identical facts, bumping importance', async () => {
    const s = makeStore()
    const a = await s.addMemory('User loves filter coffee in the morning', 0.5)
    expect((await s.addMemory('user loves filter coffee in the morning!', 0.5)).status).toBe('duplicate')
    expect((await s.addMemory('User loves filter coffee in the morning today', 0.8)).status).toBe('duplicate')
    expect(s.listMemories()).toHaveLength(1)
    expect(s.listMemories()[0]!.importance).toBeGreaterThan(0.5)
    expect(a.status).toBe('added')
  })
  // Real nomic scores "...on Monday" vs "...on Tuesday" at 0.94, i.e. a near-duplicate. This stub makes every pair one.
  const sameVector: Embedder = { embed: async () => ({ vector: Float32Array.from([1, 0, 0, 0]), model: 'stub' }) }

  it('a near-duplicate with newer wording replaces the old text (corrections win)', async () => {
    const s = makeStore(sameVector)
    await s.addMemory('User has a Juspay interview on Monday')
    expect((await s.addMemory('User has a Juspay interview on Tuesday')).status).toBe('duplicate')
    expect(s.listMemories().map((m) => m.text)).toEqual(['User has a Juspay interview on Tuesday'])
    expect((await s.search('anything', 3))[0]?.text).toContain('Tuesday') // vector index updated too
  })
  it('does not replace a fuller memory with a much terser one', async () => {
    const s = makeStore(sameVector)
    await s.addMemory('User has a Juspay interview on Monday at the Bengaluru office')
    await s.addMemory('Juspay interview Monday')
    expect(s.listMemories()).toHaveLength(1)
    expect(s.listMemories()[0]!.text).toContain('Bengaluru office')
  })
  it('keeps distinct facts separate', async () => {
    const s = makeStore()
    await s.addMemory('User works at a startup in Pune')
    await s.addMemory('User is preparing for the CAT exam')
    expect(s.listMemories()).toHaveLength(2)
  })
  it('vector search returns the relevant memory first', async () => {
    const s = makeStore()
    await s.addMemory('User has a Juspay interview on Monday')
    await s.addMemory('User supports Chennai Super Kings in IPL')
    await s.addMemory('User is allergic to peanuts and dislikes spicy food')
    const hits = await s.search('how did the Juspay interview go on Monday', 2)
    expect(hits[0]?.text).toContain('Juspay')
    expect(hits.length).toBeLessThanOrEqual(2)
  })
  it('returns nothing for unrelated queries instead of noise', async () => {
    const s = makeStore()
    await s.addMemory('User has a Juspay interview on Monday')
    expect(await s.search('zzzz qqqq xxxx', 5)).toEqual([])
  })
  it('works without any embedder (lexical fallback)', async () => {
    const s = makeStore(null)
    await s.addMemory('User has a Juspay interview on Monday')
    const hits = await s.search('Juspay kaisa gaya', 3)
    expect(hits).toHaveLength(1)
  })
  it('falls back to lexical search when the embedder throws', async () => {
    const broken: Embedder = { embed: async () => { throw new Error('down') } }
    const s = makeStore(broken)
    await s.addMemory('User has a Juspay interview on Monday')
    expect((await s.search('Juspay', 3)).length).toBe(1)
  })
  it('rebuilds the index when the embedding model changes', async () => {
    let model: Embedder = new FakeEmbedder('fake:a', 64)
    const switching: Embedder = { embed: (t) => model.embed(t) }
    const s = makeStore(switching)
    await s.addMemory('User has a Juspay interview on Monday')
    model = new FakeEmbedder('fake:b', 32) // different model AND dimension
    await s.addMemory('User supports Chennai Super Kings in IPL')
    const hits = await s.search('Chennai Super Kings match', 3)
    expect(hits.some((h) => h.text.includes('Chennai'))).toBe(true)
    expect((await s.search('Juspay interview', 3)).some((h) => h.text.includes('Juspay'))).toBe(true)
  })
  it('marks retrieved memories as used', async () => {
    const s = makeStore()
    await s.addMemory('User has a Juspay interview on Monday')
    await s.search('Juspay interview', 3)
    expect(s.listMemories()[0]!.lastUsedAt).not.toBeNull()
  })
})

describe('MemoryStore: profile, mood, settings, wipe', () => {
  it('stores profile, mood and settings', () => {
    const s = makeStore(null, () => 1000)
    s.setProfile('name', 'Satyam')
    s.setProfile('name', 'Sam')
    expect(s.getProfile()).toEqual({ name: 'Sam' })
    s.setMood({ value: 0.3, reason: 'x', updatedAt: 5 })
    expect(s.getMood()).toEqual({ value: 0.3, reason: 'x', updatedAt: 5 })
    s.setSetting('rolling_summary', 'abc')
    expect(s.getSetting('rolling_summary')).toBe('abc')
  })
  it('wipe removes everything', async () => {
    const s = makeStore()
    await s.addMemory('User has a Juspay interview on Monday')
    s.addMessage('user', 'hi')
    s.setProfile('name', 'X')
    s.wipe()
    expect(s.listMemories()).toEqual([])
    expect(s.recentMessages(5)).toEqual([])
    expect(s.getProfile()).toEqual({})
  })
})
