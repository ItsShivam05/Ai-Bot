import { describe, expect, it } from 'vitest'
import { ProviderError, type LLMProvider } from './provider'
import { AllProvidersFailedError, LLMRouter } from './router'
import { toChatError } from './friendlyError'

const ok = (id: string): LLMProvider => ({ id, label: id, isConfigured: () => true, chat: async () => ({ text: id, provider: id, model: 'm' }) })
const failing = (id: string, kind: ProviderError['kind']): LLMProvider => ({
  id, label: id, isConfigured: () => true,
  chat: async () => { throw new ProviderError(id, kind, 'x') }
})
const req = { messages: [{ role: 'user' as const, content: 'hi' }] }

describe('LLMRouter', () => {
  it('uses the first provider when it works', async () => {
    expect((await new LLMRouter([ok('a'), ok('b')]).chat(req)).provider).toBe('a')
  })
  it('falls back on 429 and on other errors', async () => {
    expect((await new LLMRouter([failing('a', 'rate_limited'), ok('b')]).chat(req)).provider).toBe('b')
    expect((await new LLMRouter([failing('a', 'unreachable'), failing('b', 'auth'), ok('c')]).chat(req)).provider).toBe('c')
  })
  it('skips unconfigured providers', async () => {
    const off: LLMProvider = { ...ok('a'), isConfigured: () => false }
    expect((await new LLMRouter([off, ok('b')]).chat(req)).provider).toBe('b')
  })
  it('wraps unknown thrown errors', async () => {
    const boom: LLMProvider = { ...ok('a'), chat: async () => { throw new Error('boom') } }
    await expect(new LLMRouter([boom]).chat(req)).rejects.toMatchObject({ errors: [{ provider: 'a', kind: 'unknown' }] })
  })
  it('throws AllProvidersFailedError with the collected errors', async () => {
    const err = await new LLMRouter([failing('a', 'unreachable'), failing('b', 'rate_limited')]).chat(req).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(AllProvidersFailedError)
    expect((err as AllProvidersFailedError).errors).toHaveLength(2)
  })
})

describe('toChatError', () => {
  it('suggests installing Ollama when unreachable', () => {
    const e = toChatError(new AllProvidersFailedError([new ProviderError('ollama', 'unreachable', '')]), 'llama3.2:3b')
    expect(e.helpUrl).toContain('ollama.com')
  })
  it('handles nothing configured and rate limits', () => {
    expect(toChatError(new AllProvidersFailedError([]), 'm').code).toBe('no_provider')
    expect(toChatError(new AllProvidersFailedError([new ProviderError('groq', 'rate_limited', '')]), 'm').message).toContain('ruk')
  })
})
