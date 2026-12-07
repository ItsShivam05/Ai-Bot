import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three'

/** Which pixels of a texture count as "the part we recolour" (hue range in degrees, minimum saturation). */
export interface HueBand {
  from: number
  to: number
  minSat: number
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255
  g /= 255
  b /= 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  if (d === 0) return [0, 0, l]
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h * 60, s, l]
}

function hueToRgb(p: number, q: number, t: number): number {
  if (t < 0) t += 1
  if (t > 1) t -= 1
  if (t < 1 / 6) return p + (q - p) * 6 * t
  if (t < 1 / 2) return q
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
  return p
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) return [l * 255, l * 255, l * 255]
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const k = h / 360
  return [hueToRgb(p, q, k + 1 / 3) * 255, hueToRgb(p, q, k) * 255, hueToRgb(p, q, k - 1 / 3) * 255]
}

const inBand = (h: number, s: number, band: HueBand): boolean => s >= band.minSat && h >= band.from && h <= band.to

/**
 * A texture whose hue can be shifted at runtime. Only pixels inside `band` move (e.g. the green outfit
 * but not skin, the blond hair but not the eyelashes), so one slider recolours one thing.
 * Works on a CPU copy once per change (1024x1024 takes a few ms), so the shader stays a plain map.
 */
export class RecolorTexture {
  readonly texture: CanvasTexture
  private readonly canvas: HTMLCanvasElement
  private readonly ctx: CanvasRenderingContext2D
  private readonly original: ImageData
  /** Circular mean hue of the pixels in the band: what "original" means in degrees. */
  readonly refHue: number

  constructor(bitmap: ImageBitmap, private readonly band: HueBand) {
    this.canvas = document.createElement('canvas')
    this.canvas.width = bitmap.width
    this.canvas.height = bitmap.height
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true })!
    this.ctx.drawImage(bitmap, 0, 0)
    this.original = this.ctx.getImageData(0, 0, bitmap.width, bitmap.height)
    this.refHue = this.meanHue()
    this.texture = new CanvasTexture(this.canvas)
    this.texture.colorSpace = SRGBColorSpace
    this.texture.anisotropy = 8
    // Maya exports can have UVs outside 0..1: repeat, don't clamp to the gray border.
    this.texture.wrapS = this.texture.wrapT = RepeatWrapping
  }

  private meanHue(): number {
    const d = this.original.data
    let x = 0
    let y = 0
    for (let i = 0; i < d.length; i += 4) {
      if ((d[i + 3] ?? 255) < 128) continue
      const [h, s] = rgbToHsl(d[i]!, d[i + 1]!, d[i + 2]!)
      if (!inBand(h, s, this.band)) continue
      x += Math.cos((h * Math.PI) / 180) * s
      y += Math.sin((h * Math.PI) / 180) * s
    }
    const deg = (Math.atan2(y, x) * 180) / Math.PI
    return x === 0 && y === 0 ? (this.band.from + this.band.to) / 2 : (deg + 360) % 360
  }

  /** Shift the band to `hue` degrees; null restores the original. */
  setHue(hue: number | null): void {
    if (hue === null) {
      this.ctx.putImageData(this.original, 0, 0)
    } else {
      const delta = hue - this.refHue
      const out = new ImageData(new Uint8ClampedArray(this.original.data), this.original.width, this.original.height)
      const d = out.data
      for (let i = 0; i < d.length; i += 4) {
        const [h, s, l] = rgbToHsl(d[i]!, d[i + 1]!, d[i + 2]!)
        if (!inBand(h, s, this.band)) continue
        const [r, g, b] = hslToRgb((h + delta + 360) % 360, s, l)
        d[i] = r
        d[i + 1] = g
        d[i + 2] = b
      }
      this.ctx.putImageData(out, 0, 0)
    }
    this.texture.needsUpdate = true
  }
}
