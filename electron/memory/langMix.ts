/**
 * Estimates how much Hindi vs English a user writes (Roman-script Hinglish or Devanagari),
 * so the persona can mirror it. Lexicon-based and deliberately conservative: words that
 * exist in both languages ("to", "do", "me", "the", "hi") are never counted.
 */
const HINDI = new Set(
  `hai hain nahi nahin nai kya kyun kyu kaise kaisa kaisi kaun kab kahan kidhar mera meri mere tera teri tere tum tumhara tumhari aap aapka
  main mai hum hamara yaar bhai acha accha achha theek thik kal aaj abhi bahut bohot bohat kuch koi sab sabse aur ya par lekin magar toh
  ho hoon hun raha rahi rahe gaya gayi gaye kar karna karo karta karti karte kiya kiye liya diya chalo chal bata batao bol bolo sun suno
  dekh dekho mat haan han ji arey arre oye wah ghar khana khaya paani raat subah shaam din dost pyaar dil zindagi kaam paisa matlab
  samajh samjha pata mujhe tujhe usko isko unhe humein apna apni apne wo woh ye yeh ka ki ke ko mein pe tak bhi thoda zyada jyada sirf bas
  phir fir wala wali wale lagta lagti lag laga hua hui hue tha thi kuchh nikla milega milta milti jaana jaao aana aao rehta rehti
  samay waqt log insaan sach jhooth bilkul pakka shayad kyunki isliye jab tab jahan wahan yahan kitna kitni kitne itna itni itne bhot
  sirf chahiye chahta chahti mil gaya hogaya padhai naukri shaadi mummy papa didi bhaiya`.split(/\s+/)
)

const ENGLISH = new Set(
  `the a an and or but are was were be been i you she it we they my your this that of in on at for with from by not no yes does did
  have has had will would can could should what why how when where who so if just really very good bad ok okay work interview exam office
  today tomorrow yesterday time day night morning friend love like want need know think going get got call meet thank thanks please sorry
  hello hey bro man nice great happy sad tired busy movie match game college class job boss meeting project phone message am them their
  our him her his its there here then than also about because again always never maybe sure tell talk feel feeling life people some
  something nothing everything anything much many more most too only still even after before while into out up down over under watch
  eat sleep home back well right wrong thing things best better worse new old big small long short free ready late early help try`.split(/\s+/)
)

const DEVANAGARI = /\p{Script=Devanagari}/u

export interface MixCounts {
  hindi: number
  english: number
}

export function countMix(text: string): MixCounts {
  let hindi = 0
  let english = 0
  for (const tok of text.toLowerCase().match(/[\p{L}\p{M}']+/gu) ?? []) {
    if (DEVANAGARI.test(tok)) hindi++
    else if (HINDI.has(tok)) hindi++
    else if (ENGLISH.has(tok)) english++
  }
  return { hindi, english }
}

/** Hindi share 0..1 of one message, or null if too few classifiable words to say anything. */
export function hindiRatio(text: string): number | null {
  const { hindi, english } = countMix(text)
  return hindi + english >= 3 ? hindi / (hindi + english) : null
}

/** Exponential moving average so one odd message doesn't swing the mix. */
export function updateRatio(prev: number | undefined, sample: number, alpha = 0.3): number {
  return prev === undefined ? sample : prev + (sample - prev) * alpha
}
