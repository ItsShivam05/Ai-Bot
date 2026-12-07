import { VRM, VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm'
import {
  AmbientLight,
  Box3,
  DirectionalLight,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { Emotion, Gesture } from '../../shared/constants'
import { ExpressionController } from './expressions'
import { GestureLayer } from './gestures'
import { IdleBehavior } from './idle'
import type { LipSyncDriver } from './lipsync'

/** What the chat layer needs from the avatar. */
export interface AvatarController {
  setEmotion(e: Emotion, intensity: number): void
  playGesture(g: Gesture): void
  setThinking(on: boolean): void
  setUserTyping(on: boolean): void
}

/** Owns the Three.js scene, the VRM and the render loop. React only mounts/unmounts it. */
export class VrmAvatar implements AvatarController {
  readonly renderer: WebGLRenderer
  private readonly scene = new Scene()
  private readonly camera = new PerspectiveCamera(28, 1, 0.1, 50)
  private last = performance.now()
  private readonly probe = document.createElement('canvas')
  private readonly probeCtx: CanvasRenderingContext2D
  private vrm: VRM | null = null
  private idle: IdleBehavior | null = null
  private gestures: GestureLayer | null = null
  private expressions: ExpressionController | null = null
  private lipSync: LipSyncDriver | null = null
  private mouthOpen = new Set<string>()
  private raf = 0

  constructor(private readonly canvas: HTMLCanvasElement) {
    // preserveDrawingBuffer lets hitTest() read back alpha for click-through.
    this.renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true })
    this.renderer.setClearAlpha(0)
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))

    this.scene.add(new AmbientLight(0xffffff, 1.1))
    const key = new DirectionalLight(0xffffff, 1.6)
    key.position.set(1, 2, 3)
    this.scene.add(key)

    this.probe.width = this.probe.height = 1
    this.probeCtx = this.probe.getContext('2d', { willReadFrequently: true })!
  }

  async load(url: string): Promise<void> {
    const loader = new GLTFLoader()
    loader.register((parser) => new VRMLoaderPlugin(parser))
    const gltf = await loader.loadAsync(url)
    const vrm = gltf.userData['vrm'] as VRM | undefined
    if (!vrm) throw new Error('File is not a VRM model')

    VRMUtils.rotateVRM0(vrm) // VRM0 models face -Z; normalise to +Z
    this.scene.add(vrm.scene)
    this.vrm = vrm
    this.idle = new IdleBehavior(vrm)
    this.gestures = new GestureLayer(vrm)
    this.expressions = new ExpressionController(vrm)
    this.frameModel(vrm)
  }

  /** Frame the model's full height, centred, with a little headroom. */
  private frameModel(vrm: VRM): void {
    const box = new Box3().setFromObject(vrm.scene)
    const size = box.getSize(new Vector3())
    const centre = box.getCenter(new Vector3())
    const fov = (this.camera.fov * Math.PI) / 180
    const dist = (size.y * 0.58) / Math.tan(fov / 2)
    this.camera.position.set(0, centre.y, dist)
    this.camera.lookAt(0, centre.y, 0)
  }

  resize(width: number, height: number): void {
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / Math.max(1, height)
    this.camera.updateProjectionMatrix()
  }

  /** Swap the lip sync driver (amplitude now; a viseme-based one later). null = mouth closed. */
  setLipSync(driver: LipSyncDriver | null): void {
    this.lipSync = driver
  }

  private applyMouth(dt: number): void {
    const em = this.vrm?.expressionManager
    if (!em) return
    const lip = this.lipSync?.update(dt) ?? {}
    const merged: Record<string, number> = { ...lip, aa: Math.max(lip.aa ?? 0, this.gestures?.mouth ?? 0) }
    for (const [name, v] of Object.entries(merged)) {
      if (v > 0 || this.mouthOpen.has(name)) em.setValue(name, Math.min(1, v))
      if (v > 0) this.mouthOpen.add(name)
      else this.mouthOpen.delete(name)
    }
  }

  setEmotion(e: Emotion, intensity: number): void {
    this.expressions?.set(e, intensity)
  }
  playGesture(g: Gesture): void {
    this.gestures?.play(g)
  }
  setThinking(on: boolean): void {
    this.gestures?.setThinking(on)
  }
  setUserTyping(on: boolean): void {
    this.idle?.setAttention(on ? 'chat' : 'cursor')
  }

  /** Normalised cursor relative to the avatar: x right, y up, both in [-1, 1]. */
  setCursor(nx: number, ny: number): void {
    this.idle?.setCursor(nx, ny)
  }

  /** True if the pixel under (x, y) in CSS px of the canvas is non-transparent. */
  hitTest(x: number, y: number): boolean {
    if (!this.vrm) return false
    const r = this.canvas.getBoundingClientRect()
    const sx = this.canvas.width / r.width
    const sy = this.canvas.height / r.height
    const px = Math.floor((x - r.left) * sx)
    const py = Math.floor((y - r.top) * sy)
    if (px < 0 || py < 0 || px >= this.canvas.width || py >= this.canvas.height) return false
    this.probeCtx.clearRect(0, 0, 1, 1)
    this.probeCtx.drawImage(this.canvas, px, py, 1, 1, 0, 0, 1, 1)
    return (this.probeCtx.getImageData(0, 0, 1, 1).data[3] ?? 0) > 16
  }

  start(): void {
    const loop = (): void => {
      this.raf = requestAnimationFrame(loop)
      const now = performance.now()
      const dt = Math.min((now - this.last) / 1000, 0.1)
      this.last = now
      this.idle?.update(dt)
      this.gestures?.update(dt)
      this.expressions?.update(dt)
      this.applyMouth(dt)
      this.vrm?.update(dt)
      this.renderer.render(this.scene, this.camera)
    }
    loop()
  }

  dispose(): void {
    cancelAnimationFrame(this.raf)
    if (this.vrm) VRMUtils.deepDispose(this.vrm.scene)
    this.renderer.dispose()
  }
}
