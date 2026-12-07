import { ProviderError, type ChatRequest, type ChatResponse, type LLMProvider } from './provider'

interface OllamaChatResponse {
  message?: { content?: string }
  prompt_eval_count?: number
  eval_count?: number
  error?: string
}

export class OllamaProvider implements LLMProvider {
  readonly id = 'ollama'
  readonly label = 'Ollama (local)'

  constructor(
    private readonly model: string,
    private readonly baseUrl = 'http://localhost:11434',
    private readonly timeoutMs = 120_000
  ) {}

  isConfigured(): boolean {
    return true // reachability is only known by trying; failures fall through to the next provider
  }

  private async post(req: ChatRequest): Promise<Response> {
    try {
      return await fetch(`${this.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: this.model,
          messages: req.messages,
          stream: false,
          // Keep the model in RAM between messages; cold loads take 10-40 s on CPU.
          keep_alive: '30m',
          ...(req.json ? { format: 'json' } : {}),
          options: { temperature: req.temperature ?? 0.8, num_predict: req.maxTokens ?? 400 }
        }),
        signal: AbortSignal.timeout(this.timeoutMs)
      })
    } catch (e) {
      if (e instanceof Error && e.name === 'TimeoutError') throw new ProviderError(this.id, 'timeout', 'Ollama timed out')
      throw new ProviderError(this.id, 'unreachable', 'Ollama is not reachable')
    }
  }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    let res = await this.post(req)
    if (res.status >= 500) {
      // A cold model load can fail once on CPU; one retry is usually enough.
      await new Promise((r) => setTimeout(r, 2000))
      res = await this.post(req)
    }

    if (res.status === 404) throw new ProviderError(this.id, 'model_missing', `Model ${this.model} not pulled`)
    if (!res.ok) throw new ProviderError(this.id, 'unknown', `Ollama HTTP ${res.status}`)

    const data = (await res.json()) as OllamaChatResponse
    const text = data.message?.content
    if (!text) throw new ProviderError(this.id, 'bad_response', data.error ?? 'Empty response from Ollama')
    return {
      text,
      provider: this.id,
      model: this.model,
      promptTokens: data.prompt_eval_count,
      completionTokens: data.eval_count
    }
  }
}
