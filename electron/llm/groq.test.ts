import { afterEach, describe, expect, it, vi } from 'vitest'
import { GroqProvider } from './groq'

const ok = () => new Response(JSON.stringify({ choices: [{ message: { content: '{"messages":["hi"]}' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }), { status: 200 })
const limited = (retryAfter?: string) => new Response('{}', { status: 429, headers: retryAfter ? { 'retry-after': retryAfter } : {} })
const req = { messages: [{ role: 'user' as const, content: 'hi' }] }
const provider = () => new GroqProvider('openai/gpt-oss-120b', async () => 'gsk_test')

afterEach(() => vi.restoreAllMocks())

describe('GroqProvider', () => {
  it('waits and retries once on a short 429', async () => {
    const f = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(limited('0.01')).mockResolvedValueOnce(ok())
    expect((await provider().chat(req)).text).toContain('hi')
    expect(f).toHaveBeenCalledTimes(2)
  })
  it('does not wait on a long 429 (lets the router fall back)', async () => {
    const f = vi.spyOn(globalThis, 'fetch').mockResolvedValue(limited('45'))
    await expect(provider().chat(req)).rejects.toMatchObject({ kind: 'rate_limited' })
    expect(f).toHaveBeenCalledTimes(1)
  })
  it('gives up after one retry', async () => {
    const f = vi.spyOn(globalThis, 'fetch').mockResolvedValue(limited('0.01'))
    await expect(provider().chat(req)).rejects.toMatchObject({ kind: 'rate_limited' })
    expect(f).toHaveBeenCalledTimes(2)
  })
  it('adds low reasoning effort for gpt-oss and surfaces API error text for a bad model', async () => {
    const f = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ error: { message: 'The model `x` does not exist' } }), { status: 404 }))
    await expect(provider().chat(req)).rejects.toMatchObject({ kind: 'model_missing', message: expect.stringContaining('does not exist') })
    expect(JSON.parse((f.mock.calls[0]![1] as RequestInit).body as string).reasoning_effort).toBe('low')
  })
})
