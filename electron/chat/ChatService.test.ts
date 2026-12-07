import { describe, expect, it } from 'vitest'
import { ProviderError, type ChatRequest, type LLMProvider } from '../llm/provider'
import { LLMRouter } from '../llm/router'
import { makeStore } from '../memory/testUtils'
import { DEFAULT_PERSONA } from '../persona/types'
import { ChatService } from './ChatService'

const json = (o: object): string => JSON.stringify(o)
const provider = (texts: string[], seen: ChatRequest[] = []): LLMProvider => {
  let i = 0
  return {
    id: 'fake', label: 'fake', isConfigured: () => true,
    chat: async (req) => { seen.push(req); return { text: texts[Math.min(i++, texts.length - 1)]!, provider: 'fake', model: 'm' } }
  }
}
const mk = (p: LLMProvider, store = makeStore()) => ({
  store,
  svc: new ChatService({ getRouter: () => new LLMRouter([p]), getPersona: () => DEFAULT_PERSONA, getOllamaModel: () => 'm', store })
})
const system = (req: ChatRequest): string => req.messages[0]!.content

describe('ChatService', () => {
  it('returns a structured reply and persists the turn', async () => {
    const { svc, store } = mk(provider([json({ messages: ['hey!'], emotion: 'happy', intensity: 0.9, gesture: 'wave' })]))
    const r = await svc.send('hi')
    expect(r.ok && r.reply).toMatchObject({ messages: ['hey!'], emotion: 'happy', gesture: 'wave', crisis: false })
    expect(store.recentMessages(10).map((m) => m.role)).toEqual(['user', 'assistant'])
  })

  it('replaces explicit output with a deflection and does not remember it', async () => {
    const { svc, store } = mk(provider([json({ messages: ['send nudes'], memory_candidates: ['user wants nudes pics'] })]))
    const r = await svc.send('hi')
    expect(r.ok && r.reply.messages[0]).toContain('nahi karti')
    await new Promise((r) => setTimeout(r, 20))
    expect(store.listMemories()).toHaveLength(0)
  })

  it('crisis returns the fixed reply, never calls the model, and stores NOTHING', async () => {
    const seen: ChatRequest[] = []
    const { svc, store } = mk(provider(['{}'], seen))
    const r = await svc.send('I want to die')
    expect(r.ok && r.reply).toMatchObject({ crisis: true, memoryCandidates: [], emotion: 'sad' })
    expect(r.ok && r.reply.messages.join(' ')).toContain('akele nahi')
    expect(seen).toHaveLength(0)
    expect(store.recentMessages(10)).toEqual([])
    expect(store.getMood()).toBeNull()
  })

  it('crisis still answers when every provider is down', async () => {
    const down: LLMProvider = { id: 'o', label: 'o', isConfigured: () => true, chat: async () => { throw new ProviderError('o', 'unreachable', '') } }
    const r = await mk(down).svc.send('mujhe khudkushi ka mann hai')
    expect(r.ok && r.reply.crisis).toBe(true)
  })

  it('gives a friendly error when providers are down', async () => {
    const down: LLMProvider = { id: 'ollama', label: 'o', isConfigured: () => true, chat: async () => { throw new ProviderError('ollama', 'unreachable', '') } }
    const r = await mk(down).svc.send('hi')
    expect(!r.ok && r.error.helpUrl).toContain('ollama.com')
  })

  it('stores memory candidates (deduplicated) and learns the name', async () => {
    const reply = json({ messages: ['acha!'], memory_candidates: ['User has a Juspay interview on Monday'] })
    const { svc, store } = mk(provider([reply]))
    await svc.send('mera naam satyam hai, Monday ko interview hai')
    await svc.send('phir se bata raha hoon interview Monday ko hai')
    await new Promise((r) => setTimeout(r, 50))
    expect(store.listMemories()).toHaveLength(1)
    expect(store.getProfile()['name']).toBe('Satyam')
  })

  it('injects retrieved memories, profile and summary into the next prompt', async () => {
    const seen: ChatRequest[] = []
    const store = makeStore()
    await store.addMemory('User has a Juspay interview on Monday')
    store.setProfile('city', 'Pune')
    store.setSetting('rolling_summary', 'User is job hunting.')
    await mk(provider([json({ messages: ['ok'] })], seen), store).svc.send('Juspay interview kaisa hoga?')
    const sys = system(seen[0]!)
    expect(sys).toContain('Juspay interview on Monday')
    expect(sys).toContain('city: Pune')
    expect(sys).toContain('job hunting')
  })

  it('mirrors the user language mix and never sends more than 12 history messages', async () => {
    const seen: ChatRequest[] = []
    const store = makeStore()
    for (let i = 0; i < 40; i++) store.addMessage(i % 2 ? 'assistant' : 'user', `old ${i}`)
    const { svc } = mk(provider([json({ messages: ['ok'] })], seen), store)
    await svc.send('kya kar raha hai yaar aaj kya plan hai')
    expect(system(seen[0]!)).toMatch(/9\d% Hindi|100% Hindi/)
    expect(seen[0]!.messages.length).toBe(1 + 12 + 1)
  })

  it('a failed turn does not change mood or profile (retry-safe)', async () => {
    const down: LLMProvider = { id: 'o', label: 'o', isConfigured: () => true, chat: async () => { throw new ProviderError('o', 'rate_limited', '') } }
    const { svc, store } = mk(down)
    await svc.send('mera naam satyam hai, tu bekaar hai')
    expect(store.getMood()).toBeNull()
    expect(store.getProfile()).toEqual({})
    expect(store.recentMessages(5)).toEqual([])
  })

  it('tells the model not to invent real-world events', async () => {
    const seen: ChatRequest[] = []
    await mk(provider([json({ messages: ['ok'] })], seen)).svc.send('hi')
    expect(system(seen[0]!)).toContain('Never invent real-world facts')
  })

  it('rudeness softens tone via the mood hint, without guilt-tripping language', async () => {
    const seen: ChatRequest[] = []
    const { svc } = mk(provider([json({ messages: ['hmm'] })], seen))
    await svc.send('tu bekaar hai, shut up')
    await svc.send('kya haal hai')
    const sys = system(seen[1]!)
    expect(sys).toContain('quiet')
    expect(sys).toContain('guilt mat do')
  })
})
