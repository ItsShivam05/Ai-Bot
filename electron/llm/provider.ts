export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface ChatRequest {
  messages: ChatMessage[]
  /** Ask the model for a JSON object. */
  json?: boolean
  temperature?: number
  maxTokens?: number
}

export interface ChatResponse {
  text: string
  provider: string
  model: string
  promptTokens?: number
  completionTokens?: number
}

export type ProviderErrorKind =
  | 'unreachable' // Ollama not installed / not running, or no network
  | 'rate_limited'
  | 'auth'
  | 'model_missing'
  | 'bad_response'
  | 'timeout'
  | 'unknown'

export class ProviderError extends Error {
  constructor(
    readonly provider: string,
    readonly kind: ProviderErrorKind,
    message: string
  ) {
    super(message)
    this.name = 'ProviderError'
  }
}

export interface LLMProvider {
  readonly id: string
  readonly label: string
  /** Cheap local check (e.g. API key present). Unconfigured providers are skipped by the router. */
  isConfigured(): boolean | Promise<boolean>
  chat(req: ChatRequest): Promise<ChatResponse>
}
