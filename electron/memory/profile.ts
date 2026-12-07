/** Instant, regex-based profile catches (name). Richer fields (city, job) come from the summarizer. */
const NAME_PATTERNS: RegExp[] = [
  /\bmera\s+naam\s+hai\s+([\p{L}]{2,20})/iu,
  /\bmera\s+naam\s+([\p{L}]{2,20})\s+hai\b/iu,
  /\bmy\s+name\s+is\s+([\p{L}]{2,20})/iu,
  /\bcall\s+me\s+([\p{L}]{2,20})/iu
]
const NOT_NAMES = new Set(['not', 'nahi', 'hai', 'kya', 'the', 'a', 'an', 'is', 'bhi'])

export function extractProfile(text: string): Record<string, string> {
  for (const re of NAME_PATTERNS) {
    const m = re.exec(text)
    const raw = m?.[1]
    if (raw && !NOT_NAMES.has(raw.toLowerCase())) {
      return { name: raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase() }
    }
  }
  return {}
}

/** Profile keys the summarizer may set (everything else is ignored). */
export const PROFILE_KEYS = ['name', 'gender', 'city', 'hometown', 'occupation', 'college', 'company'] as const
