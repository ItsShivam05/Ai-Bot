import { useEffect, useRef, useState } from 'react'
import { speechPlayer } from '../voice/player'
import { ElfAvatar, type AvatarController } from './ElfAvatar'
import { AmplitudeLipSync } from './lipsync'
import { getLook, setLook, useLook } from './look'

/**
 * Owns the 3D elf on a canvas. Dragging the canvas orbits the camera, wheel zooms, double-click toggles
 * full-body / close-up. `floating` adds what only the transparent desktop window needs: cursor gaze and
 * click-through hit testing (the window itself is moved with the grip button, since drag now rotates).
 */
export function useAvatar(modelDir: string, floating: boolean, avatarRef: React.RefObject<AvatarController | null>) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const elfRef = useRef<ElfAvatar | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const look = useLook()

  useEffect(() => {
    const canvas = canvasRef.current!
    const avatar = new ElfAvatar(canvas)
    elfRef.current = avatar
    avatar.setLipSync(new AmplitudeLipSync(() => speechPlayer.level()))
    avatar.onFramingChange = (framing) => setLook({ framing })
    avatarRef.current = avatar
    let disposed = false
    let clickThrough = true
    if (floating) window.saathi.setClickThrough(true)

    const setThrough = (v: boolean): void => {
      if (v !== clickThrough) {
        clickThrough = v
        window.saathi.setClickThrough(v)
      }
    }

    const fit = (): void => avatar.resize(canvas.clientWidth, canvas.clientHeight)
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(canvas)

    avatar
      .load(modelDir)
      .then(() => {
        if (disposed) return
        avatar.applyLook(getLook())
        avatar.start()
        setLoading(false)
      })
      .catch((e: unknown) => {
        if (disposed) return
        setError(e instanceof Error ? e.message : String(e))
        setLoading(false)
      })

    let offCursor = (): void => {}
    let pointerDown = false
    const onDown = (): void => {
      pointerDown = true
    }
    const onUp = (): void => {
      pointerDown = false
    }
    if (floating) {
      // Cursor comes from main (works while click-through): drives gaze + hit-testing.
      offCursor = window.saathi.onCursor(({ x, y, width, height }) => {
        avatar.setCursor((x - width / 2) / 500, -(y - height * 0.3) / 500)
        if (pointerDown) return // keep the window interactive for the whole orbit drag
        const el = document.elementFromPoint(x, y)
        const overUi = el?.closest('[data-interactive]') != null
        setThrough(!(overUi || avatar.hitTest(x, y)))
      })
      canvas.addEventListener('pointerdown', onDown)
      window.addEventListener('pointerup', onUp)
    }

    return () => {
      disposed = true
      offCursor()
      ro.disconnect()
      canvas.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointerup', onUp)
      avatarRef.current = null
      elfRef.current = null
      avatar.dispose()
    }
  }, [modelDir, floating, avatarRef])

  useEffect(() => {
    elfRef.current?.applyLook(look)
  }, [look, loading])

  return { canvasRef, error, loading }
}
