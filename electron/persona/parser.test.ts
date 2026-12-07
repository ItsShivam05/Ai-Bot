import { describe, expect, it, vi } from 'vitest'
import { extractJson, parseOrRepair, parseReply } from './parser'

const good = '{"messages":["arey wah! 😄","batao batao!"],"emotion":"happy","intensity":0.8,"gesture":"wave","voice_style":"excited","memory_candidates":["interview on Monday"]}'

describe('parseReply', () => {
  it('parses a valid reply', () => {
    const r = parseReply(good)
    expect(r.ok && r.reply.messages).toHaveLength(2)
    expect(r.ok && r.reply.gesture).toBe('wave')
  })
  it('handles code fences and surrounding chatter', () => {
    expect(parseReply('Sure!\n```json\n' + good + '\n```').ok).toBe(true)
  })
  it('normalises case, clamps intensity, defaults bad enums', () => {
    const r = parseReply('{"messages":["hi"],"emotion":"HAPPY","intensity":7,"gesture":"dance","voice_style":"loud"}')
    expect(r.ok && r.reply).toMatchObject({ emotion: 'happy', intensity: 1, gesture: 'none', voice_style: 'neutral', memory_candidates: [] })
  })
  it('accepts a single string as messages', () => {
    const r = parseReply('{"messages":"hello"}')
    expect(r.ok && r.reply.messages).toEqual(['hello'])
  })
  it('splits " | "-joined messages into separate ones', () => {
    const r = parseReply('{"messages":["arey wah! | batao batao"]}')
    expect(r.ok && r.reply.messages).toEqual(['arey wah!', 'batao batao'])
  })
  it('rejects missing/empty messages and non-JSON', () => {
    expect(parseReply('{"messages":[]}').ok).toBe(false)
    expect(parseReply('{"emotion":"happy"}').ok).toBe(false)
    expect(parseReply('no json here').ok).toBe(false)
    expect(() => extractJson('nope')).toThrow()
  })
})

describe('parseOrRepair', () => {
  it('does not call repair for valid output', async () => {
    const repair = vi.fn()
    await parseOrRepair(good, repair)
    expect(repair).not.toHaveBeenCalled()
  })
  it('retries once and uses the repaired output', async () => {
    const repair = vi.fn().mockResolvedValue(good)
    const r = await parseOrRepair('{"messages":', repair)
    expect(repair).toHaveBeenCalledTimes(1)
    expect(r.messages[0]).toContain('arey')
  })
  it('falls back to plain prose when repair also fails', async () => {
    const r = await parseOrRepair('haan yaar bilkul', async () => 'still bad')
    expect(r.messages).toEqual(['haan yaar bilkul'])
  })
  it('throws when nothing usable', async () => {
    await expect(parseOrRepair('{"messages":[]}', async () => '{}')).rejects.toThrow()
  })

  it('strips leaked schema lines from plain-text fallback and keeps quick replies', async () => {
    const raw = 'heyy!\nkaisa chal raha hai sab?\nquick_replies: ["Mood thoda off hai", “Sab theek”, "Batata hoon"]'
    const r = await parseOrRepair(raw, async () => 'still bad')
    expect(r.messages).toEqual(['heyy!', 'kaisa chal raha hai sab?'])
    expect(r.quick_replies).toEqual(['Mood thoda off hai', 'Sab theek', 'Batata hoon'])
  })
})
