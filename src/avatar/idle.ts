import type { VRM } from '@pixiv/three-vrm'
import { Object3D } from 'three'

const rand = (a: number, b: number): number => a + Math.random() * (b - a)
const damp = (cur: number, target: number, lambda: number, dt: number): number =>
  cur + (target - cur) * (1 - Math.exp(-lambda * dt))

/** Arm rest pose (radians around Z). Tweak if a model's arms look off. */
export const ARM_DOWN = 1.15

/**
 * Always-on "alive" layer: breathing, blinking, micro head/eye drift,
 * occasional glance-away, and subtle cursor following.
 * Later phases layer emotion/gesture/lip-sync on top via the expression manager.
 */
export class IdleBehavior {
  /** Eye target for VRM lookAt; positioned in world space each frame. */
  readonly gazeTarget = new Object3D()

  private t = 0
  private blinkIn = rand(2, 5)
  private blinkPhase = -1 // <0 = not blinking, else 0..1
  private doubleBlink = false
  private glanceIn = rand(6, 12)
  private glanceLeft = 0
  private glanceOffset = { x: 0, y: 0 }
  private cursor = { x: 0, y: 0 } // normalized -1..1 (y up)
  private head = { x: 0, y: 0 }
  private gaze = { x: 0, y: 0 }
  private headWorldY = 1.4
  private attention: 'cursor' | 'chat' = 'cursor'
  private tilt = 0

  constructor(private readonly vrm: VRM) {
    vrm.scene.add(this.gazeTarget)
    if (vrm.lookAt) vrm.lookAt.target = this.gazeTarget
    const head = vrm.humanoid.getNormalizedBoneNode('head')
    if (head) this.headWorldY = head.getWorldPosition(this.gazeTarget.position.clone()).y
  }

  setCursor(nx: number, ny: number): void {
    this.cursor.x = Math.max(-1, Math.min(1, nx))
    this.cursor.y = Math.max(-1, Math.min(1, ny))
  }

  /** 'chat': look toward the chat area with a slight head tilt (user is typing). */
  setAttention(a: 'cursor' | 'chat'): void {
    this.attention = a
  }

  update(dt: number): void {
    this.t += dt
    const h = this.vrm.humanoid
    const t = this.t

    // Relaxed arms (models load in T-pose).
    const lArm = h.getNormalizedBoneNode('leftUpperArm')
    const rArm = h.getNormalizedBoneNode('rightUpperArm')
    if (lArm) lArm.rotation.z = -ARM_DOWN
    if (rArm) rArm.rotation.z = ARM_DOWN

    // Breathing.
    const breath = Math.sin(t * 1.5)
    const chest = h.getNormalizedBoneNode('chest') ?? h.getNormalizedBoneNode('spine')
    if (chest) chest.rotation.x = breath * 0.012
    const spine = h.getNormalizedBoneNode('spine')
    if (spine) spine.rotation.z = Math.sin(t * 0.35) * 0.008
    const shoulders = breath * 0.015
    const lSh = h.getNormalizedBoneNode('leftShoulder')
    const rSh = h.getNormalizedBoneNode('rightShoulder')
    if (lSh) lSh.rotation.z = shoulders
    if (rSh) rSh.rotation.z = -shoulders

    // Glance away and back.
    this.glanceIn -= dt
    if (this.glanceIn <= 0 && this.glanceLeft <= 0) {
      this.glanceLeft = rand(0.9, 1.6)
      this.glanceOffset = { x: rand(-0.7, 0.7), y: rand(-0.5, 0.1) }
      this.glanceIn = rand(6, 14)
    }
    let glance = { x: 0, y: 0 }
    if (this.glanceLeft > 0) {
      this.glanceLeft -= dt
      glance = this.glanceOffset
    }

    // Gaze = cursor (subtle) + glance + tiny drift. Head follows less than the eyes.
    const chat = this.attention === 'chat'
    const tx = (chat ? 0 : this.cursor.x * 0.8) + (chat ? 0 : glance.x) + Math.sin(t * 0.7) * 0.05
    const ty = (chat ? -0.7 : this.cursor.y * 0.5 + glance.y) + Math.sin(t * 0.9 + 1) * 0.04
    this.gaze.x = damp(this.gaze.x, tx, 8, dt)
    this.gaze.y = damp(this.gaze.y, ty, 8, dt)
    this.head.x = damp(this.head.x, -ty * 0.12 + Math.sin(t * 0.5) * 0.015, 4, dt)
    this.head.y = damp(this.head.y, tx * 0.22 + Math.sin(t * 0.37) * 0.02, 4, dt)

    const head = h.getNormalizedBoneNode('head')
    if (head) {
      head.rotation.x = this.head.x
      head.rotation.y = this.head.y
      this.tilt = damp(this.tilt, chat ? 0.07 : 0, 4, dt)
      head.rotation.z = this.tilt
    }
    const neck = h.getNormalizedBoneNode('neck')
    if (neck) {
      neck.rotation.x = this.head.x * 0.4
      neck.rotation.y = this.head.y * 0.4
    }
    // VRM faces +Z toward the camera; place the target in front of it.
    this.gazeTarget.position.set(this.gaze.x * 0.6, this.headWorldY + this.gaze.y * 0.4, 2)

    // Blinking.
    const em = this.vrm.expressionManager
    if (em) {
      this.blinkIn -= dt
      if (this.blinkIn <= 0 && this.blinkPhase < 0) {
        this.blinkPhase = 0
        this.doubleBlink = Math.random() < 0.12
      }
      let blink = 0
      if (this.blinkPhase >= 0) {
        this.blinkPhase += dt / 0.16
        blink = this.blinkPhase < 0.5 ? this.blinkPhase * 2 : Math.max(0, 2 - this.blinkPhase * 2)
        if (this.blinkPhase >= 1) {
          this.blinkPhase = -1
          this.blinkIn = this.doubleBlink ? 0.12 : rand(2.2, 6)
          this.doubleBlink = false
        }
      }
      em.setValue('blink', blink)
    }
  }
}
