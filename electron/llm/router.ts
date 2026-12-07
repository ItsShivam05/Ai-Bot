import type { ChatRequest, ChatResponse, LLMProvider } from './provider'
import { ProviderError } from './provider'

export class AllProvidersFailedError extends Error {
  constructor(
    /** Empty when nothing was configured. */
    readonly errors: ProviderError[]
  ) {
    super(errors.length ? 'All LLM providers failed' : 'No LLM provider configured')
    this.name = 'AllProvidersFailedError'
  }
}

/** Tries providers in the user's order; any error (incl. 429) falls through to the next one. */
export class LLMRouter {
  constructor(private readonly providers: LLMProvider[]) {}

  async chat(req: ChatRequest): Promise<ChatResponse> {
    const errors: ProviderError[] = []
    for (const p of this.providers) {
      if (!(await p.isConfigured())) continue
      try {
        return await p.chat(req)
      } catch (e) {
        errors.push(e instanceof ProviderError ? e : new ProviderError(p.id, 'unknown', String(e)))
      }
    }
    throw new AllProvidersFailedError(errors)
  }
}
