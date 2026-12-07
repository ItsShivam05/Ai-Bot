import { describe, expect, it } from 'vitest'
import { applyTone, BASELINE, classifyTone, decayMood, HALF_LIFE_H, MIN_MOOD, moodHint, type Mood } from './mood'

const H = 3_600_000
const at = (value: number, t = 0): Mood => ({ value, reason: 'r', updatedAt: t })

describe('mood', () => {
  it('starts at baseline', () => {
    expect(decayMood(null, 5).value).toBe(BASELINE)
  })
  it('decays toward baseline: half the gap after one half-life', () => {
    const m = decayMood(at(-0.4), HALF_LIFE_H * H)
    expect(m.value).toBeCloseTo(BASELINE + (-0.4 - BASELINE) / 2)
  })
  it('always returns toward baseline given enough time (from low and high)', () => {
    expect(Math.abs(decayMood(at(-0.6), 72 * H).value - BASELINE)).toBeLessThan(0.01)
    expect(Math.abs(decayMood(at(1), 72 * H).value - BASELINE)).toBeLessThan(0.01)
  })
  it('classifies tone', () => {
    expect(classifyTone('tu bahut bekaar hai, shut up')).toBe('rude')
    expect(classifyTone('sorry yaar, galti ho gayi')).toBe('apology')
    expect(classifyTone('sorry I called you stupid')).toBe('apology')
    expect(classifyTone('thank you so much!')).toBe('kind')
    expect(classifyTone('aaj kya khaya?')).toBe('neutral')
  })
  it('rudeness lowers mood but never below the floor', () => {
    let m = at(BASELINE)
    for (let i = 0; i < 10; i++) m = applyTone(m, 'rude', 0)
    expect(m.value).toBe(MIN_MOOD)
  })
  it('an apology restores at least baseline', () => {
    const low = applyTone(at(BASELINE), 'rude', 0)
    expect(applyTone(low, 'apology', 0).value).toBeGreaterThanOrEqual(BASELINE)
  })
  it('low-mood hint never allows guilt-tripping', () => {
    const h = moodHint(-0.4)!
    expect(h).toMatch(/guilt mat do/)
    expect(h).toMatch(/taana mat maaro/)
    expect(moodHint(BASELINE)).toBeNull()
  })
})
