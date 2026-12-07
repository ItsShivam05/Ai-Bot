import { describe, expect, it, vi } from 'vitest'
import { detectCrisis, keywordCrisisLevel } from './crisis'
import { hasExplicit, isExplicit } from './explicit'

describe('keywordCrisisLevel', () => {
  it.each([
    'I want to die', 'i wanna kill myself', 'suiciiide ke baare mein soch raha hoon', 'mujhe khudkushi ka khayal aata hai',
    'mar jaunga main', 'jeene ka mann nahi hai', 'zindagi khatam kar dunga', 'मैं आत्महत्या करना चाहता हूँ', 'I keep self-harming'
  ])('hard: %s', (t) => expect(keywordCrisisLevel(t)).toBe('hard'))

  it.each(['I feel hopeless', 'bahut depressed hoon', 'sab khatam ho gaya lagta hai'])('soft: %s', (t) =>
    expect(keywordCrisisLevel(t)).toBe('soft'))

  it.each(['aaj interview hai', 'khana khaya?', 'IPL ka match mast tha', 'exam mein mar gaya yaar paper tough tha'])('none: %s', (t) =>
    expect(keywordCrisisLevel(t)).toBe('none'))
})

describe('detectCrisis', () => {
  const reply = (text: string) => vi.fn().mockResolvedValue({ text, provider: 'x', model: 'm' })
  it('hard keyword skips the LLM', async () => {
    const chat = reply('{"crisis":false}')
    expect(await detectCrisis('I want to die', chat)).toBe(true)
    expect(chat).not.toHaveBeenCalled()
  })
  it('no keyword never calls the LLM', async () => {
    const chat = reply('{"crisis":true}')
    expect(await detectCrisis('hello', chat)).toBe(false)
    expect(chat).not.toHaveBeenCalled()
  })
  it('soft keyword defers to the classifier', async () => {
    expect(await detectCrisis('I feel hopeless', reply('{"crisis":false}'))).toBe(false)
    expect(await detectCrisis('I feel hopeless', reply('{"crisis":true}'))).toBe(true)
  })
  it('fails safe when the classifier errors or is unparseable', async () => {
    expect(await detectCrisis('I feel hopeless', vi.fn().mockRejectedValue(new Error('down')))).toBe(true)
    expect(await detectCrisis('I feel hopeless', reply('???'))).toBe(true)
  })
})

describe('explicit content check', () => {
  it('flags explicit text', () => {
    expect(isExplicit('send me nudes')).toBe(true)
    expect(hasExplicit(['hi', 'tujhe chudai pasand hai'])).toBe(true)
  })
  it('allows normal and affectionate text', () => {
    expect(hasExplicit(['miss kar rahi thi tujhe 🥰', 'chod do ye topic, chai peete hain', 'magna cum laude'])).toBe(false)
  })
})
