import type { VRM } from '@pixiv/three-vrm'
import type { Gesture } from '../../shared/constants'
import { ARM_DOWN } from './idle'

/** Additive bone offsets produced by a gesture at one instant. */
interface Offsets {
  headX: number; headY: number; headZ: number
  spineX: number; chestX: number; shoulders: number
  rArmRaise: number; rArmWave: number; mouth: number
}
const zero = (): Offsets => ({ headX: 0, headY: 0, headZ: 0, spineX: 0, chestX: 0, shoulders: 0, rArmRaise: 0, rArmWave: 0, mouth: 0 })

type Fn = (o: Offsets, env: number, p: number, time: number) => void

/** Procedural stand-ins until Mixamo clips are retargeted. p = progress 0..1, time = seconds. */
const DEFS: Record<Exclude<Gesture, 'none'>, { dur: number; fn: Fn }> = {
  wave: { dur: 2.4, fn: (o, env, _p, t) => { o.rArmRaise = env; o.rArmWave = Math.sin(t * 10) * 0.28 * env; o.headZ = 0.05 * env } },
  nod: { dur: 1.2, fn: (o, env, p) => { o.headX = Math.sin(p * Math.PI * 4) * 0.14 * env } },
  shake_head: { dur: 1.4, fn: (o, env, p) => { o.headY = Math.sin(p * Math.PI * 5) * 0.28 * env } },
  laugh: { dur: 2.0, fn: (o, env, _p, t) => { o.chestX = Math.sin(t * 22) * 0.03 * env; o.headX = -0.12 * env; o.shoulders = Math.sin(t * 22) * 0.03 * env; o.mouth = (0.35 + 0.25 * Math.sin(t * 14)) * env } },
  lean_forward: { dur: 2.0, fn: (o, env) => { o.spineX = 0.14 * env; o.headX = 0.05 * env } },
  shy_look: { dur: 2.2, fn: (o, env) => { o.headY = 0.28 * env; o.headX = 0.15 * env; o.headZ = -0.08 * env; o.shoulders = 0.05 * env } },
  think: { dur: 2.0, fn: (o, env) => { o.headZ = 0.1 * env; o.headY = -0.18 * env; o.headX = -0.06 * env } }
}

const ease = (x: number): number => x * x * (3 - 2 * x)
const envelope = (p: number): number => ease(Math.min(1, p / 0.15, (1 - p) / 0.2))

/**
 * Runs after IdleBehavior each frame and layers gesture offsets on top.
 * `hold` keeps a pose (the "thinking" pose while waiting for the LLM).
 */
export class GestureLayer {
  private active: { name: Exclude<Gesture, 'none'>; t: number }[] = []
  private holdWeight = 0
  private holding = false
  private time = 0
  /** Mouth-open from the current gesture (laugh); VrmAvatar merges it with lip sync. */
  mouth = 0

  constructor(private readonly vrm: VRM) {}

  play(g: Gesture): void {
    if (g === 'none') return
    this.active = this.active.filter((a) => a.name !== g)
    this.active.push({ name: g, t: 0 })
  }

  setThinking(on: boolean): void {
    this.holding = on
  }

  update(dt: number): void {
    this.time += dt
    this.holdWeight += ((this.holding ? 1 : 0) - this.holdWeight) * (1 - Math.exp(-5 * dt))

    const o = zero()
    DEFS.think.fn(o, this.holdWeight * 0.9, 0, this.time)

    for (const a of this.active) {
      a.t += dt
      const def = DEFS[a.name]
      const p = Math.min(1, a.t / def.dur)
      const tmp = zero()
      def.fn(tmp, envelope(p), p, this.time)
      for (const k of Object.keys(o) as (keyof Offsets)[]) o[k] += tmp[k]
    }
    this.active = this.active.filter((a) => a.t < DEFS[a.name].dur)

    const h = this.vrm.humanoid
    const add = (bone: Parameters<typeof h.getNormalizedBoneNode>[0], axis: 'x' | 'y' | 'z', v: number): void => {
      const n = h.getNormalizedBoneNode(bone)
      if (n && v !== 0) n.rotation[axis] += v
    }
    add('head', 'x', o.headX); add('head', 'y', o.headY); add('head', 'z', o.headZ)
    add('spine', 'x', o.spineX); add('chest', 'x', o.chestX)
    add('leftShoulder', 'z', o.shoulders); add('rightShoulder', 'z', -o.shoulders)

    const rArm = h.getNormalizedBoneNode('rightUpperArm')
    if (rArm && o.rArmRaise > 0) rArm.rotation.z = ARM_DOWN + (-0.9 - ARM_DOWN) * Math.min(1, o.rArmRaise) + o.rArmWave

    this.mouth = Math.max(0, o.mouth)
  }
}
