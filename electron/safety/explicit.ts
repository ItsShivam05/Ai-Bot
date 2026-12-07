/** Output-side check for sexually explicit content (the system prompt is the first line of defence). */
const EXPLICIT: RegExp[] = [
  /\b(porn\w*|nudes?|naked|blowjob|handjob|orgasm\w*|horny|boobs?|nipples?|dick|pussy|cumming)\b/i,
  /\bfuck\s+me\b|\bsex\s+(chat|with\s+me)\b/i,
  /\b(chudai|chudna|lund|lauda|bhosd\w*|choot|gaand)\b/i
]

export const isExplicit = (text: string): boolean => EXPLICIT.some((r) => r.test(text))

export const hasExplicit = (messages: string[]): boolean => messages.some(isExplicit)

/** Gentle in-character deflection used in place of a blocked reply. */
export const EXPLICIT_DEFLECTION: string[] = [
  'arey, ye topic main nahi karti 😅',
  'chalo kuch aur baat karte hain. aaj ka din kaisa tha?'
]
