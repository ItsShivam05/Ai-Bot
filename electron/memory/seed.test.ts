import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { applySeed, parseSeed } from './seed'
import type { Embedder } from './embeddings'
import { makeStore } from './testUtils'
import { buildSystemPrompt } from '../persona/promptBuilder'
import { DEFAULT_PERSONA } from '../persona/types'

const seed = parseSeed(JSON.stringify({
  _help: 'ignored',
  profile: { name: 'Shivam', gender: 'male', evil: 'x' },
  core: ['Shivam is a software engineer'],
  memories: ['Shivam supports Mumbai Indians in the IPL', 'Shivam is learning to play guitar'],
  companion: { name: 'Saathi', relationship: 'girlfriend' }
}))

describe('personal seed', () => {
  it('imports profile (whitelisted keys), core facts, memories and companion', async () => {
    const s = makeStore()
    expect(await applySeed(s, seed, 'h1')).toBe(true)
    expect(s.getProfile()).toEqual({ name: 'Shivam', gender: 'male' })
    expect(JSON.parse(s.getSetting('core_facts')!)).toEqual(['Shivam is a software engineer'])
    expect(JSON.parse(s.getSetting('companion')!)).toMatchObject({ relationship: 'girlfriend' })
    expect(s.listMemories()).toHaveLength(2)
  })
  it('is idempotent: same hash does nothing, changed hash does not duplicate', async () => {
    const s = makeStore()
    await applySeed(s, seed, 'h1')
    expect(await applySeed(s, seed, 'h1')).toBe(false)
    expect(await applySeed(s, seed, 'h2')).toBe(true)
    expect(s.listMemories()).toHaveLength(2)
  })
  it('seeded memories are searchable', async () => {
    const s = makeStore()
    await applySeed(s, seed, 'h1')
    expect((await s.search('who do you think wins the IPL, Mumbai Indians?', 2))[0]?.text).toContain('Mumbai Indians')
  })
  it('accepts an empty seed and rejects malformed ones', () => {
    expect(parseSeed('{}')).toMatchObject({ core: [], memories: [] })
    expect(() => parseSeed('{"memories":"nope"}')).toThrow()
  })
})

describe('relationship + core facts in the prompt', () => {
  it('adds the relationship, keeps honesty/no-pressure, and lists core facts', () => {
    const p = buildSystemPrompt({ ...DEFAULT_PERSONA, relationship: 'girlfriend' }, new Date(2026, 0, 1, 12), undefined, { core: ['Shivam is a software engineer'] })
    expect(p).toContain("user's girlfriend")
    expect(p).toContain('honest that you are an AI')
    expect(p).toContain('never pressure, guilt-trip or isolate')
    expect(p).toContain('Always remember about them:\n- Shivam is a software engineer')
    expect(p).toContain('never sexually explicit')
  })
  it('has no relationship line by default', () => {
    expect(buildSystemPrompt(DEFAULT_PERSONA, new Date(2026, 0, 1, 12))).not.toContain('Relationship:')
  })
})

describe('memory layers, versioning and corrections', () => {
  const layered = parseSeed(JSON.stringify({
    guidance: ['Give a hint first, then the concept, then the minimal fix'],
    memories: [
      { kind: 'identity', text: 'Shivam has solved 800+ problems on LeetCode', asOf: 'earlier profile' },
      { kind: 'trait', text: 'Shivam seems self-critical (inferred, not confirmed)' },
      { kind: 'goal', text: 'Shivam wants to secure a good software engineering internship' }
    ]
  }))

  it('stores kind and as-of, gives inferred traits lower importance, and saves guidance', async () => {
    const s = makeStore()
    await applySeed(s, layered, 'h')
    const rows = s.listMemories()
    expect(rows.map((r) => r.kind)).toEqual(['identity', 'trait', 'goal'])
    expect(rows[0]!.asOf).toBe('earlier profile')
    expect(rows[1]!.importance).toBeLessThan(rows[2]!.importance)
    expect(rows.every((r) => r.source === 'seed')).toBe(true)
    expect(JSON.parse(s.getSetting('guidance')!)).toHaveLength(1)
  })

  it('as-of date comes back with search hits', async () => {
    const s = makeStore()
    await applySeed(s, layered, 'h')
    expect((await s.search('how many LeetCode problems solved', 1))[0]?.asOf).toBe('earlier profile')
  })

  it('does not merge similar-looking seed items (exact dedupe only)', async () => {
    const same: Embedder = { embed: async () => ({ vector: Float32Array.from([1, 0, 0]), model: 'stub' }) }
    const s = makeStore(same)
    await applySeed(s, layered, 'h')
    expect(s.listMemories()).toHaveLength(3)
  })

  it('a changed seed replaces seed memories but keeps chat-learned and user-corrected ones', async () => {
    const s = makeStore()
    await applySeed(s, layered, 'h1')
    await s.addMemory('User had biryani for dinner yesterday', 0.5) // learned in chat
    const trait = s.listMemories().find((m) => m.kind === 'trait')!
    await s.editMemory(trait.id, 'Shivam is self-critical but improving')
    await applySeed(s, layered, 'h2')
    const texts = s.listMemories().map((m) => m.text)
    expect(texts).toContain('User had biryani for dinner yesterday')
    expect(texts).toContain('Shivam is self-critical but improving')
    expect(texts.filter((t) => t.includes('800+'))).toHaveLength(1) // not duplicated
  })

  it('editMemory corrects text, marks it user-written and updates search', async () => {
    const s = makeStore()
    const { id } = await s.addMemory('User has a Juspay interview on Monday', 0.5)
    expect(await s.editMemory(id!, 'User has an Amazon interview on Friday')).toBe(true)
    const row = s.listMemories()[0]!
    expect(row).toMatchObject({ text: 'User has an Amazon interview on Friday', source: 'user' })
    expect((await s.search('Amazon interview Friday', 1))[0]?.text).toContain('Amazon')
    expect(await s.editMemory(9999, 'nope nope nope')).toBe(false)
  })
})

describe('prompt: guidance, as-of and inferred-trait rules', () => {
  it('lists guidance and warns that inferred traits are guesses', () => {
    const p = buildSystemPrompt(DEFAULT_PERSONA, new Date(2026, 0, 1, 12), undefined, { guidance: ['Give a hint first'], memories: ['Shivam has solved 800+ problems on LeetCode (as of 2026)'] })
    expect(p).toContain('How to treat him (always):\n- Give a hint first')
    expect(p).toContain('(as of 2026)')
    expect(p).toContain('are guesses about him, not facts')
    expect(p).toContain('Never invent achievements')
  })
})

// Validates the real personal file when present (it is git-ignored, so this is skipped on a fresh clone).
describe.skipIf(!existsSync('personal/about-me.json'))('personal/about-me.json', () => {
  // Read inside each test: a skipped describe still runs its body, so reading here would crash without the file.
  const load = () => parseSeed(readFileSync('personal/about-me.json', 'utf8'))
  it('is valid and keeps the always-on parts short', () => {
    const seed = load()
    expect(seed.core.length).toBeLessThanOrEqual(10)
    expect(seed.guidance.length).toBeLessThanOrEqual(12)
    expect(seed.core.join(' ').length + seed.guidance.join(' ').length).toBeLessThan(3600) // ~900 tokens
  })
  it('never seeds the unverified "Knight" badge or a day-based contest streak', () => {
    const all = JSON.stringify(load())
    expect(all).not.toMatch(/knight/i)
    expect(all).not.toMatch(/390/)
  })
  it('marks every dated number as of-a-date and keeps traits flagged as inferred', () => {
    const mems = load().memories.map((m) => (typeof m === 'string' ? { text: m, kind: 'fact' as const } : m))
    for (const m of mems.filter((m) => /solved|rating|-star|CGPA/.test(m.text))) expect('asOf' in m && m.asOf).toBeTruthy()
    for (const m of mems.filter((m) => m.kind === 'trait')) expect(m.text).toMatch(/inferred/)
  })
})
