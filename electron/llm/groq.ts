import { ProviderError, type ChatRequest, type ChatResponse, type LLMProvider } from './provider'

const MAX_RETRY_WAIT_S = 10

interface GroqResponse {
  choices?: { message?: { content?: string } }[]
  usage?: { prompt_tokens?: number; completion_tokens?: number }
}

/** Bring-your-own-key. `getKey` is called per request so key changes apply immediately. */
export class GroqProvider implements LLMProvider {
  readonly id = 'groq'
  readonly label = 'Groq (cloud)'

  constructor(
    private readonly model: string,
    private readonly getKey: () => Promise<string | null>,
    private readonly timeoutMs = 30_000
  ) {}

  async isConfigured(): Promise<boolean> {
    return Boolean(await this.getKey())
  }

  private async post(key: string, req: ChatRequest, strictJson = true): Promise<Response> {
    const useJsonMode = Boolean(req.json) && strictJson
    // gpt-oss reasoning tokens count toward max_tokens; leave headroom so JSON isn't cut off mid-object.
    const reasoning = this.model.startsWith('openai/gpt-oss')
    const maxTokens = (req.maxTokens ?? 400) + (reasoning ? 400 : 0)
    try {
      return await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({
          model: this.model,
          messages: req.messages,
          temperature: req.temperature ?? 0.8,
          max_tokens: maxTokens,
          ...(useJsonMode ? { response_format: { type: 'json_object' } } : {}),
          // gpt-oss models are reasoning models: keep thinking short so replies aren't cut off or slow.
          ...(reasoning ? { reasoning_effort: 'low' } : {})
        }),
        signal: AbortSignal.timeout(this.timeoutMs)
      })
    } catch (e) {
      if (e instanceof Error && e.name === 'TimeoutError') throw new ProviderError(this.id, 'timeout', 'Groq timed out')
      throw new ProviderError(this.id, 'unreachable', 'Groq is not reachable')
    }
  }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    const key = await this.getKey()
    if (!key) throw new ProviderError(this.id, 'auth', 'No Groq API key')

    let res = await this.post(key, req)
    if (res.status === 429) {
      // Free tiers cap tokens per minute. A short wait beats falling back to a slow local model.
      const wait = Number(res.headers.get('retry-after'))
      if (Number.isFinite(wait) && wait > 0 && wait <= MAX_RETRY_WAIT_S) {
        await new Promise((r) => setTimeout(r, wait * 1000 + 250))
        res = await this.post(key, req)
      }
    }

    if (res.status === 400 && req.json) {
      // Groq's strict JSON mode rejects the whole reply when the model's JSON is slightly off
      // ("failed_generation"). Retry in plain mode; our own parser/repair handles the output.
      const body = await res.clone().text().catch(() => '')
      if (/failed_generation|Failed to generate JSON/i.test(body)) res = await this.post(key, req, false)
    }

    if (res.status === 429) throw new ProviderError(this.id, 'rate_limited', 'Groq rate limit')
    if (res.status === 401 || res.status === 403) throw new ProviderError(this.id, 'auth', 'Groq key rejected')
    if (!res.ok) {
      // Groq's error body describes the problem (bad model, bad params); it never echoes the key.
      let detail = ''
      try {
        detail = ((await res.json()) as { error?: { message?: string } }).error?.message?.slice(0, 200) ?? ''
      } catch {
        /* no body */
      }
      const kind = res.status === 404 || /model/i.test(detail) ? 'model_missing' : 'unknown'
      throw new ProviderError(this.id, kind, `Groq HTTP ${res.status}${detail ? `: ${detail}` : ''}`)
    }

    const data = (await res.json()) as GroqResponse
    const text = data.choices?.[0]?.message?.content
    if (!text) throw new ProviderError(this.id, 'bad_response', 'Empty response from Groq')
    return {
      text,
      provider: this.id,
      model: this.model,
      promptTokens: data.usage?.prompt_tokens,
      completionTokens: data.usage?.completion_tokens
    }
  }
}
