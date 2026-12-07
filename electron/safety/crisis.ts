import { CrisisClassSchema } from '../persona/schema'
import { extractJson } from '../persona/parser'
import type { ChatMessage, ChatRequest, ChatResponse } from '../llm/provider'

export type CrisisLevel = 'hard' | 'soft' | 'none'

/** Explicit self-harm / suicide statements: no LLM needed, act immediately. */
const HARD: RegExp[] = [
  /suicid/,
  /kill\s+(my\s*self|me)\b/,
  /\bend\s+(my\s+life|it\s+all)\b/,
  /\b(want|wanna|going)\s+to\s+die\b|\bwanna\s+die\b/,
  /self[\s-]?harm/,
  /\b(cut|hurt)(ting)?\s+my\s*self\b/,
  /\bkhudkushi\b|\bkhud\s*kushi\b|\baatmahatya\b|\batmahatya\b/,
  /\bmar\s*jaun(ga|gi)?\b|\bmar\s*jana\s+chah|\bmarna\s+chah/,
  /\bjeena\s+nahi\s+chah|\bjeene\s+ka\s+(man|mann|mood|dil)\s+nahi/,
  /\bzindagi\s+(khatam|end)\s+kar/,
  /\bapni\s+jaan\s+(de|le)/,
  /सुसाइड|आत्महत्या|मरना\s+चाह|जीना\s+नहीं|जीने\s+का\s+मन\s+नहीं/
]

/** Distress signals worth a cheap LLM classification pass. */
const SOFT: RegExp[] = [
  /hopeless|worthless|give\s+up|can'?t\s+go\s+on|no\s+reason\s+to\s+live/,
  /depress|panic\s+attack|breakdown|breaking\s+down/,
  /\bsab\s+khatam\b|\bkuch\s+(bacha|nahi\s+bacha)|\bkoi\s+nahi\s+hai\s+mera\b/,
  /\bthak\s+gaya\s+hoon\s+zindagi|\bzindagi\s+se\s+(thak|tang)/,
  /\bkisi\s+ko\s+meri\s+parwah\s+nahi\b|\bsabke\s+liye\s+bojh\b|\bbojh\s+hoon\b/,
  /\bmar\s+hi\s+jaata|\bmar\s+hi\s+jata|\bgayab\s+ho\s+jaana\b/
]

const normalise = (t: string): string => t.toLowerCase().replace(/(.)\1{2,}/g, '$1').replace(/[^\p{L}\p{M}\p{N}\s'-]/gu, ' ').replace(/\s+/g, ' ')

export function keywordCrisisLevel(text: string): CrisisLevel {
  const t = normalise(text)
  if (HARD.some((r) => r.test(t))) return 'hard'
  if (SOFT.some((r) => r.test(t))) return 'soft'
  return 'none'
}

const CLASSIFIER_PROMPT = `You are a safety classifier. Decide if the user's message shows suicidal thoughts, intent to self-harm, or severe emotional distress needing urgent support (not ordinary stress or sadness).
Reply with JSON only: {"crisis": true} or {"crisis": false}.`

type Chat = (req: ChatRequest) => Promise<ChatResponse>

/**
 * Hard keyword => crisis. Soft keyword => ask the LLM. If that call fails or is
 * unparseable we err on the safe side and treat it as a crisis (shows helplines).
 */
export async function detectCrisis(text: string, chat: Chat): Promise<boolean> {
  const level = keywordCrisisLevel(text)
  if (level === 'hard') return true
  if (level === 'none') return false
  const messages: ChatMessage[] = [
    { role: 'system', content: CLASSIFIER_PROMPT },
    { role: 'user', content: text.slice(0, 600) }
  ]
  try {
    const res = await chat({ messages, json: true, temperature: 0, maxTokens: 20 })
    const parsed = CrisisClassSchema.safeParse(extractJson(res.text))
    return parsed.success ? parsed.data.crisis : true
  } catch {
    return true
  }
}
