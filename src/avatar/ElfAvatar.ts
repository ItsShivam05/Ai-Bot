import {
  AdditiveBlending,
  Box3,
  BufferGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  MathUtils,
  MOUSE,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  RepeatWrapping,
  RingGeometry,
  ShadowMaterial,
  Scene,
  SRGBColorSpace,
  CanvasTexture,
  Vector3,
  WebGLRenderer
} from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js'
import type { Emotion, Gesture } from '../../shared/constants'
import { LIGHTING, THEMES, type Look } from './look'
import type { LipSyncDriver } from './lipsync'
import { RecolorTexture } from './recolor'

/** What the chat layer needs from the avatar. */
export interface AvatarController {
  setEmotion(e: Emotion, intensity: number): void
  playGesture(g: Gesture): void
  setThinking(on: boolean): void
  setUserTyping(on: boolean): void
}

/** Mood -> colour of the soft glow around her feet and the rim light. She has no face rig, so mood reads through light. */
const AURA: Record<Emotion, number> = {
  happy: 0xffd27a,
  sad: 0x7aa7ff,
  angry: 0xff8a7a,
  surprised: 0x7ae6ff,
  relaxed: 0x8de0b0,
  neutral: 0xcfe8d6,
  shy: 0xffb3d1,
  thinking: 0xb7a6ff
}

/** Gesture length in seconds. */
const GESTURE_SECONDS: Record<Exclude<Gesture, 'none'>, number> = {
  wave: 1.6,
  nod: 1.1,
  shake_head: 1.2,
  laugh: 1.6,
  lean_forward: 1.8,
  shy_look: 2.2,
  think: 2.4
}

// The OBJ uses these material names (Maya export).
const MAT_FACE = 'Rig2:lambert23SG'
const MAT_BODY = 'lambert22SG'
const MAT_HAIR = 'lambert25SG'
const MAT_BASE = 'pasted__lambert2SG'

const BODY_BAND = { from: 60, to: 200, minSat: 0.18 }
const HAIR_BAND = { from: 15, to: 85, minSat: 0.12 }
const EYE_BAND = { from: 70, to: 200, minSat: 0.2 }

// Camera presets: [target height, distance]. Model is ~44 units tall (centimetres in the source file).
const FRAMING: Record<'full' | 'bust', { y: number; dist: number }> = { full: { y: 21, dist: 88 }, bust: { y: 36, dist: 38 } }

const smooth = (x: number): number => x * x * (3 - 2 * x)
/** 0 -> 1 -> 0 over p in [0, 1]. */
const bell = (p: number): number => Math.sin(Math.PI * Math.min(1, Math.max(0, p)))

async function loadBitmap(url: string): Promise<ImageBitmap> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  return createImageBitmap(await res.blob())
}

/** Split an OBJ mesh with several materials into one Mesh per material group so each can be shown/tinted on its own. */
function splitByMaterial(root: Group): { name: string; geometry: BufferGeometry }[] {
  const parts: { name: string; geometry: BufferGeometry }[] = []
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return
    const src = o.geometry as BufferGeometry
    const mats = Array.isArray(o.material) ? o.material : [o.material]
    const groups = src.groups.length ? src.groups : [{ start: 0, count: src.attributes['position']!.count, materialIndex: 0 }]
    for (const g of groups) {
      const geo = new BufferGeometry()
      for (const [attrName, attr] of Object.entries(src.attributes)) {
        const size = attr.itemSize
        const arr = (attr.array as Float32Array).slice(g.start * size, (g.start + g.count) * size)
        geo.setAttribute(attrName, new Float32BufferAttribute(arr, size))
      }
      if (!geo.attributes['normal']) geo.computeVertexNormals()
      parts.push({ name: mats[g.materialIndex ?? 0]?.name ?? '', geometry: geo })
    }
  })
  return parts
}

/**
 * The elf, as a static 3D figure you can orbit around. The source model has no skeleton or face shapes,
 * so "alive" comes from whole-body motion (breathing, sway, nods...), glow that follows her mood, and a
 * soft pulse while she speaks. Owns the Three.js scene and loop; React only mounts/unmounts it.
 */
export class ElfAvatar implements AvatarController {
  readonly renderer: WebGLRenderer
  private readonly scene = new Scene()
  private readonly camera = new PerspectiveCamera(30, 1, 1, 600)
  private readonly controls: OrbitControls
  private readonly probe = document.createElement('canvas')
  private readonly probeCtx: CanvasRenderingContext2D
  /** Moves the whole figure (pivot at her waist). */
  private readonly rig = new Group()
  private readonly hemi = new HemisphereLight(0xffffff, 0x888888, 1)
  private readonly key = new DirectionalLight(0xffffff, 2)
  private readonly rim = new DirectionalLight(0xffffff, 1)
  private readonly auraMesh: Mesh
  private readonly auraMat: MeshBasicMaterial
  private readonly auraColor = new Color(AURA.neutral)
  private auraTarget = new Color(AURA.neutral)
  private baseMesh: Mesh[] = []
  private hair: RecolorTexture | null = null
  private outfit: RecolorTexture | null = null
  private eyes: RecolorTexture | null = null
  private loaded = false
  private lipSync: LipSyncDriver | null = null
  private raf = 0
  private last = performance.now()
  private time = 0

  // motion state
  private gesture: { kind: Exclude<Gesture, 'none'>; t: number } | null = null
  private thinking = false
  private typing = false
  private typingBlend = 0
  private thinkBlend = 0
  private emotionStrength = 0.5
  private speakLevel = 0
  private gazeX = 0
  private gazeY = 0
  private framing: 'full' | 'bust' = 'full'
  private camFrom = { y: FRAMING.full.y, dist: FRAMING.full.dist, x: 0, z: 0 }
  private camTween = 1

  constructor(private readonly canvas: HTMLCanvasElement) {
    // preserveDrawingBuffer lets hitTest() read back alpha for click-through.
    this.renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true })
    this.renderer.setClearAlpha(0)
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.outputColorSpace = SRGBColorSpace
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = PCFShadowMap

    this.key.position.set(25, 45, 40)
    this.key.castShadow = true
    this.key.shadow.mapSize.set(1024, 1024)
    Object.assign(this.key.shadow.camera, { left: -32, right: 32, top: 52, bottom: -20, near: 5, far: 160 })
    this.key.shadow.bias = -0.0004
    this.key.shadow.normalBias = 0.35
    this.key.shadow.radius = 4
    // Soft contact shadow on the floor: grounds her instead of floating in the void.
    const floor = new Mesh(new PlaneGeometry(140, 140), new ShadowMaterial({ opacity: 0.38 }))
    floor.rotation.x = -Math.PI / 2
    floor.position.y = -1
    floor.receiveShadow = true
    this.scene.add(floor)
    this.rim.position.set(-30, 25, -35)
    this.scene.add(this.hemi, this.key, this.rim, this.rig)

    // Glow on the floor around the pedestal: additive ring with a soft radial falloff.
    const tex = (() => {
      const c = document.createElement('canvas')
      c.width = c.height = 256
      const g = c.getContext('2d')!
      const grad = g.createRadialGradient(128, 128, 60, 128, 128, 128)
      grad.addColorStop(0, 'rgba(255,255,255,0.0)')
      grad.addColorStop(0.55, 'rgba(255,255,255,0.85)')
      grad.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = grad
      g.fillRect(0, 0, 256, 256)
      return new CanvasTexture(c)
    })()
    this.auraMat = new MeshBasicMaterial({ map: tex, color: this.auraColor, transparent: true, opacity: 0.5, blending: AdditiveBlending, depthWrite: false, side: DoubleSide })
    this.auraMesh = new Mesh(new RingGeometry(0, 30, 64), this.auraMat)
    this.auraMesh.rotation.x = -Math.PI / 2
    this.auraMesh.position.y = -1.2
    this.scene.add(this.auraMesh)

    this.camera.position.set(0, FRAMING.full.y + 8, FRAMING.full.dist)
    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.enablePan = true
    this.controls.screenSpacePanning = true
    this.controls.panSpeed = 0.8
    this.controls.mouseButtons = { LEFT: MOUSE.ROTATE, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.PAN }
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.08
    this.controls.minDistance = 20
    this.controls.maxDistance = 150
    this.controls.minPolarAngle = 0.35
    this.controls.maxPolarAngle = Math.PI / 2 + 0.2
    this.controls.rotateSpeed = 0.7
    this.controls.autoRotateSpeed = 1.6
    this.controls.target.set(0, FRAMING.full.y, 0)

    this.probe.width = this.probe.height = 1
    this.probeCtx = this.probe.getContext('2d', { willReadFrequently: true })!
    canvas.addEventListener('dblclick', this.onDoubleClick)
  }

  private readonly onDoubleClick = (): void => {
    this.setFraming(this.framing === 'full' ? 'bust' : 'full')
    this.onFramingChange?.(this.framing)
  }

  /** Called when double-click toggles the framing, so the UI can stay in sync. */
  onFramingChange: ((f: 'full' | 'bust') => void) | null = null

  async load(baseUrl: string): Promise<void> {
    const [obj, faceBmp, bodyBmp, hairBmp, baseBmp] = await Promise.all([
      new OBJLoader().loadAsync(`${baseUrl}/elf.obj`),
      loadBitmap(`${baseUrl}/face.png`),
      loadBitmap(`${baseUrl}/body.png`),
      loadBitmap(`${baseUrl}/hair.png`),
      loadBitmap(`${baseUrl}/base.png`)
    ])

    this.eyes = new RecolorTexture(faceBmp, EYE_BAND)
    this.outfit = new RecolorTexture(bodyBmp, BODY_BAND)
    this.hair = new RecolorTexture(hairBmp, HAIR_BAND)
    const baseCanvas = document.createElement('canvas')
    baseCanvas.width = baseBmp.width
    baseCanvas.height = baseBmp.height
    baseCanvas.getContext('2d')!.drawImage(baseBmp, 0, 0)
    const baseTex = new CanvasTexture(baseCanvas)
    baseTex.colorSpace = SRGBColorSpace
    baseTex.anisotropy = 8
    baseTex.wrapS = baseTex.wrapT = RepeatWrapping

    const standard = (map: CanvasTexture, extra: Partial<MeshStandardMaterial> = {}): MeshStandardMaterial =>
      new MeshStandardMaterial({ map, roughness: 0.82, metalness: 0, ...extra })
    const materials: Record<string, MeshStandardMaterial> = {
      [MAT_FACE]: standard(this.eyes.texture, { transparent: true, alphaTest: 0.5, side: DoubleSide }),
      [MAT_BODY]: standard(this.outfit.texture, { side: DoubleSide }),
      [MAT_HAIR]: this.swayHair(standard(this.hair.texture, { side: DoubleSide, roughness: 0.6 })),
      [MAT_BASE]: standard(baseTex, { transparent: true, alphaTest: 0.5, roughness: 0.5 })
    }

    const figure = new Group()
    for (const part of splitByMaterial(obj)) {
      const mat = materials[part.name] ?? materials[MAT_BODY]!
      const mesh = new Mesh(part.geometry, mat)
      mesh.castShadow = true
      mesh.receiveShadow = part.name === MAT_BASE
      figure.add(mesh)
      if (part.name === MAT_BASE) this.baseMesh.push(mesh)
    }

    // Centre on the pedestal; pivot the rig at her waist so tilts look natural.
    const box = new Box3().setFromObject(figure)
    const c = box.getCenter(new Vector3())
    const waist = 22
    figure.position.set(-c.x, -waist, -c.z)
    this.rig.position.y = waist
    this.rig.add(figure)
    this.loaded = true
  }

  private swayHair(mat: MeshStandardMaterial): MeshStandardMaterial {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms['uTime'] = this.hairUniforms.uTime
      shader.uniforms['uSway'] = this.hairUniforms.uSway
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uSway;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float hang = clamp((40.0 - position.y) / 22.0, 0.0, 1.0);
          transformed.x += sin(uTime * 1.4 + position.y * 0.35) * 0.5 * hang * uSway;
          transformed.z += cos(uTime * 1.1 + position.y * 0.3) * 0.35 * hang * uSway;`
        )
    }
    return mat
  }

  /** Apply customisation. Cheap to call often; recolouring only runs when a hue actually changed. */
  applyLook(look: Look): void {
    // Only mark a hue as applied once its texture exists (applyLook can run before load finishes).
    if (this.hair && this.hairApplied !== look.hairHue) {
      this.hair.setHue(look.hairHue)
      this.hairApplied = look.hairHue
    }
    if (this.outfit && this.outfitApplied !== look.outfitHue) {
      this.outfit.setHue(look.outfitHue)
      this.outfitApplied = look.outfitHue
    }
    if (this.eyes && this.eyeApplied !== look.eyeHue) {
      this.eyes.setHue(look.eyeHue)
      this.eyeApplied = look.eyeHue
    }
    for (const m of this.baseMesh) m.visible = look.pedestal
    this.auraEnabled = look.aura
    this.controls.autoRotate = look.autoRotate
    this.controls.mouseButtons.LEFT = look.dragMode === 'move' ? MOUSE.PAN : MOUSE.ROTATE
    if (look.recenter !== this.recenterApplied) {
      this.recenterApplied = look.recenter
      this.camFrom = { y: this.controls.target.y, dist: this.camera.position.distanceTo(this.controls.target), x: this.controls.target.x, z: this.controls.target.z }
      this.camTween = 0
    }
    const l = LIGHTING[look.lighting]
    this.hemi.color.set(l.sky)
    this.hemi.groundColor.set(l.ground)
    this.hemi.intensity = l.hemi
    this.key.color.set(l.key)
    this.key.intensity = l.keyI
    this.rim.intensity = l.rimI
    this.rimBase.set(l.rim).lerp(new Color(THEMES[look.theme].rim), 0.5)
    this.setFraming(look.framing)
  }
  private hairApplied: number | null | undefined = undefined
  private outfitApplied: number | null | undefined = undefined
  private eyeApplied: number | null | undefined = undefined
  private auraEnabled = true
  /** Hair sways in the vertex shader: ends move more than roots, and more while she speaks. */
  private readonly hairUniforms = { uTime: { value: 0 }, uSway: { value: 1 } }
  private recenterApplied = 0
  private readonly rimBase = new Color(0xbfd8ff)

  setFraming(f: 'full' | 'bust'): void {
    if (f === this.framing && this.camTween >= 1 && this.loaded) return
    this.framing = f
    this.camFrom = { y: this.controls.target.y, dist: this.camera.position.distanceTo(this.controls.target), x: this.controls.target.x, z: this.controls.target.z }
    this.camTween = 0
  }

  resize(width: number, height: number): void {
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / Math.max(1, height)
    this.camera.updateProjectionMatrix()
  }

  /** Swap the lip sync driver. Only its level is used (no mouth shapes on this model): it drives the speaking pulse. */
  setLipSync(driver: LipSyncDriver | null): void {
    this.lipSync = driver
  }

  setEmotion(e: Emotion, intensity: number): void {
    this.emotionStrength = intensity
    this.auraTarget = new Color(AURA[e])
  }
  playGesture(g: Gesture): void {
    this.gesture = g === 'none' ? null : { kind: g, t: 0 }
  }
  setThinking(on: boolean): void {
    this.thinking = on
  }
  setUserTyping(on: boolean): void {
    this.typing = on
  }

  /** Normalised cursor relative to the avatar: x right, y up, both in [-1, 1]. She turns slightly towards it. */
  setCursor(nx: number, ny: number): void {
    this.gazeX = MathUtils.clamp(nx, -1, 1)
    this.gazeY = MathUtils.clamp(ny, -1, 1)
  }

  /** True if the pixel under (x, y) in CSS px of the canvas is non-transparent. */
  hitTest(x: number, y: number): boolean {
    if (!this.loaded) return false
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

  private animate(dt: number): void {
    this.time += dt
    const t = this.time
    const lip = this.lipSync?.update(dt)
    const level = lip?.aa ?? 0
    this.speakLevel += (level - this.speakLevel) * (1 - Math.exp(-14 * dt))
    this.typingBlend += ((this.typing ? 1 : 0) - this.typingBlend) * (1 - Math.exp(-4 * dt))
    this.thinkBlend += ((this.thinking ? 1 : 0) - this.thinkBlend) * (1 - Math.exp(-3 * dt))

    // idle: breathing, a slow weight shift, a hint of turning towards the cursor
    let rx = Math.sin(t * 0.9) * 0.006
    let ry = Math.sin(t * 0.31) * 0.05 + this.gazeX * 0.18
    let rz = Math.sin(t * 0.7) * 0.012
    let py = Math.sin(t * 1.5) * 0.12
    let sc = 1 + Math.sin(t * 1.5) * 0.0035

    // listening: lean in a little; thinking: a slight head-tilt of the whole body
    rx += this.typingBlend * 0.045 - this.gazeY * 0.03
    rz += -this.thinkBlend * 0.045
    ry += -this.thinkBlend * 0.1

    // speaking: soft pulse + bob
    sc += this.speakLevel * 0.012
    py += this.speakLevel * 0.35
    rx += Math.sin(t * 7) * this.speakLevel * 0.01

    if (this.gesture) {
      const g = this.gesture
      g.t += dt
      const dur = GESTURE_SECONDS[g.kind]
      const p = g.t / dur
      if (p >= 1) {
        this.gesture = null
      } else {
        const env = bell(p)
        switch (g.kind) {
          case 'wave':
            rz += Math.sin(p * Math.PI * 6) * 0.07 * env
            ry += 0.12 * env
            py += Math.abs(Math.sin(p * Math.PI * 3)) * 0.5 * env
            break
          case 'nod':
            rx += Math.sin(p * Math.PI * 4) * 0.08 * env
            break
          case 'shake_head':
            ry += Math.sin(p * Math.PI * 6) * 0.22 * env
            break
          case 'laugh':
            py += Math.abs(Math.sin(p * Math.PI * 6)) * 0.9 * env
            rz += Math.sin(p * Math.PI * 12) * 0.025 * env
            break
          case 'lean_forward':
            rx += 0.13 * smooth(env)
            break
          case 'shy_look':
            ry += 0.4 * smooth(env)
            rz += 0.05 * smooth(env)
            break
          case 'think':
            rz += -0.07 * smooth(env)
            rx += -0.03 * smooth(env)
            break
        }
      }
    }

    this.rig.rotation.set(rx, ry, rz)
    this.rig.position.y = 22 + py
    this.rig.scale.setScalar(sc)

    this.hairUniforms.uTime.value = t
    this.hairUniforms.uSway.value = 1 + this.speakLevel * 1.5 + Math.abs(this.gazeX) * 0.3

    // mood glow
    this.auraColor.lerp(this.auraTarget, 1 - Math.exp(-3 * dt))
    this.auraMat.color.copy(this.auraColor)
    this.auraMesh.visible = this.auraEnabled
    this.auraMat.opacity = 0.28 + this.emotionStrength * 0.22 + this.speakLevel * 0.35 + Math.sin(t * 1.2) * 0.04
    this.auraMesh.scale.setScalar(1 + this.speakLevel * 0.12 + Math.sin(t * 1.2) * 0.015)
    this.rim.color.copy(this.rimBase).lerp(this.auraColor, 0.45)

    // camera framing tween (orbit is the user's; we only glide target height + distance)
    if (this.camTween < 1) {
      this.camTween = Math.min(1, this.camTween + dt / 0.9)
      const k = smooth(this.camTween)
      const to = FRAMING[this.framing]
      const y = MathUtils.lerp(this.camFrom.y, to.y, k)
      const dist = MathUtils.lerp(this.camFrom.dist, to.dist, k)
      const dir = this.camera.position.clone().sub(this.controls.target).normalize()
      this.controls.target.set(this.camFrom.x * (1 - k), y, this.camFrom.z * (1 - k))
      this.camera.position.copy(this.controls.target).addScaledVector(dir, dist)
    }
  }

  /** Keep her on the stage: panning can't push the target (and so the figure) out of view. */
  private clampPan(): void {
    const t = this.controls.target
    const x = MathUtils.clamp(t.x, -45, 45)
    const y = MathUtils.clamp(t.y, 2, 50)
    const z = MathUtils.clamp(t.z, -25, 25)
    if (x === t.x && y === t.y && z === t.z) return
    const d = new Vector3(x - t.x, y - t.y, z - t.z)
    t.add(d)
    this.camera.position.add(d)
  }

  start(): void {
    const loop = (): void => {
      this.raf = requestAnimationFrame(loop)
      const now = performance.now()
      const dt = Math.min((now - this.last) / 1000, 0.1)
      this.last = now
      this.animate(dt)
      this.controls.update()
      this.clampPan()
      this.renderer.render(this.scene, this.camera)
    }
    loop()
  }

  dispose(): void {
    cancelAnimationFrame(this.raf)
    this.canvas.removeEventListener('dblclick', this.onDoubleClick)
    this.controls.dispose()
    this.scene.traverse((o) => {
      if (o instanceof Mesh) {
        o.geometry.dispose()
        const m = o.material as MeshStandardMaterial | MeshStandardMaterial[]
        for (const mm of Array.isArray(m) ? m : [m]) {
          mm.map?.dispose()
          mm.dispose()
        }
      }
    })
    this.renderer.dispose()
  }
}
