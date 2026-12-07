import type { ChatError } from '../../shared/types'
import type { ProviderError } from './provider'
import { AllProvidersFailedError } from './router'

export const OLLAMA_URL = 'https://ollama.com/download'
export const GROQ_KEYS_URL = 'https://console.groq.com/keys'

/** One friendly sentence per failed provider. Messages come from our own code (status + API error text), never keys. */
function hint(e: ProviderError, ollamaModel: string): { text: string; url?: string; label?: string } {
  if (e.provider === 'ollama') {
    if (e.kind === 'unreachable') return { text: 'Ollama chalu nahi hai ya install nahi hai.', url: OLLAMA_URL, label: 'Ollama download' }
    if (e.kind === 'model_missing') return { text: `Ollama mein model "${ollamaModel}" nahi mila: terminal mein \`ollama pull ${ollamaModel}\` chalao, ya Settings mein model ka naam theek karo.` }
    if (e.kind === 'timeout') return { text: 'Ollama ne bahut der laga di (pehli baar model load hota hai, dobara try karo).' }
  }
  if (e.provider === 'groq') {
    if (e.kind === 'auth') return { text: 'Groq ki key galat lag rahi hai, Settings mein dobara daalo.', url: GROQ_KEYS_URL, label: 'Groq keys' }
    if (e.kind === 'model_missing') return { text: `Groq ko ye model nahi mila ya band ho gaya: ${e.message}. Settings mein Groq model badal ke dekho.` }
    if (e.kind === 'unreachable') return { text: 'Groq tak internet se nahi pahunch paa raha.' }
  }
  if (e.kind === 'rate_limited') return { text: `${e.provider} ne thodi der ke liye rok diya (rate limit), ek minute ruk ke try karo.` }
  return { text: `${e.provider}: ${e.message}` }
}

/** Turn router failures into a friendly Hinglish message covering every provider that failed. */
export function toChatError(err: AllProvidersFailedError, ollamaModel: string): ChatError {
  if (err.errors.length === 0) {
    return {
      code: 'no_provider',
      message: `Arey yaar, mera dimaag abhi set nahi hai. Ollama install karo aur \`ollama pull ${ollamaModel}\` chalao, ya Settings mein Groq ki free key daal do.`,
      helpUrl: OLLAMA_URL,
      helpLabel: 'Ollama download'
    }
  }
  const hints = err.errors.map((e) => hint(e, ollamaModel))
  const link = hints.find((h) => h.url)
  return { code: 'all_failed', message: hints.map((h) => h.text).join(' '), helpUrl: link?.url, helpLabel: link?.label }
}
