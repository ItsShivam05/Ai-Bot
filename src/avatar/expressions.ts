import type { VRM } from '@pixiv/three-vrm'
import type { Emotion } from '../../shared/constants'

const CHANNELS = ['happy', 'sad', 'angry', 'surprised', 'relaxed'] as const
type Channel = (typeof CHANNELS)[number]
type Mix = Partial<Record<Channel, number>>

/** VRM has no "shy"/"thinking" preset, so they are blends of the standard ones. */
const mixFor = (e: Emotion, i: number): Mix => {
  switch (e) {
    case 'happy': return { happy: i }
    case 'sad': return { sad: i }
    case 'angry': return { angry: i }
    case 'surprised': return { surprised: i }
    case 'relaxed': return { relaxed: i }
    case 'shy': return { relaxed: 0.5 * i, happy: 0.25 * i }
    case 'thinking': return { relaxed: 0.3 * i }
    default: return {}
  }
}

const HOLD_S = 10 // keep an emotion this long, then ease back to neutral
const FADE_S = 6

/** Smoothly blends emotion expressions; decays to neutral so she never stays frozen in one face. */
export class ExpressionController {
  private cur: Record<Channel, number> = { happy: 0, sad: 0, angry: 0, surprised: 0, relaxed: 0 }
  private target: Mix = {}
  private age = 0

  constructor(private readonly vrm: VRM) {}

  set(emotion: Emotion, intensity: number): void {
    this.target = mixFor(emotion, Math.min(1, Math.max(0, intensity)) * 0.9)
    this.age = 0
  }

  update(dt: number): void {
    this.age += dt
    const fade = this.age <= HOLD_S ? 1 : Math.max(0, 1 - (this.age - HOLD_S) / FADE_S)
    const k = 1 - Math.exp(-6 * dt)
    const em = this.vrm.expressionManager
    for (const c of CHANNELS) {
      this.cur[c] += ((this.target[c] ?? 0) * fade - this.cur[c]) * k
      em?.setValue(c, this.cur[c])
    }
  }
}
