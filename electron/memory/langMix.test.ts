import { describe, expect, it } from 'vitest'
import { countMix, hindiRatio, updateRatio } from './langMix'

describe('language mix', () => {
  it('detects Roman Hindi', () => {
    expect(hindiRatio('kya kar raha hai yaar, aaj kya plan hai')).toBeGreaterThan(0.85)
  })
  it('detects English', () => {
    expect(hindiRatio('I am going to the office today and then I will call you')).toBeLessThan(0.1)
  })
  it('detects a mix', () => {
    const r = hindiRatio('kal interview hai and I am very nervous yaar')!
    expect(r).toBeGreaterThan(0.3)
    expect(r).toBeLessThan(0.7)
  })
  it('counts Devanagari as Hindi', () => {
    expect(countMix('मुझे आज बहुत थकान है').hindi).toBeGreaterThanOrEqual(4)
  })
  it('ignores ambiguous words and returns null for too little signal', () => {
    expect(hindiRatio('hi')).toBeNull()
    expect(hindiRatio('ok to do me')).toBeNull()
    expect(countMix('to do me hi the').hindi).toBe(0)
  })
  it('smooths with an exponential moving average', () => {
    expect(updateRatio(undefined, 0.8)).toBe(0.8)
    expect(updateRatio(0.8, 0, 0.3)).toBeCloseTo(0.56)
  })
})
