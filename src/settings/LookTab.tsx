import { LIGHTING, THEMES, recenter, resetLook, setLook, useLook, type LightingId, type ThemeId } from '../avatar/look'

const HAIR: { label: string; hue: number | null }[] = [
  { label: 'Original', hue: null },
  { label: 'Rose', hue: 340 },
  { label: 'Copper', hue: 22 },
  { label: 'Mint', hue: 150 },
  { label: 'Sky', hue: 200 },
  { label: 'Lavender', hue: 270 }
]
const OUTFIT: { label: string; hue: number | null }[] = [
  { label: 'Original', hue: null },
  { label: 'Teal', hue: 175 },
  { label: 'Blue', hue: 215 },
  { label: 'Plum', hue: 290 },
  { label: 'Rose', hue: 340 },
  { label: 'Amber', hue: 38 }
]
const EYES: { label: string; hue: number | null }[] = [
  { label: 'Original', hue: null },
  { label: 'Sky', hue: 200 },
  { label: 'Violet', hue: 275 },
  { label: 'Rose', hue: 335 },
  { label: 'Amber', hue: 35 }
]

const swatch = (hue: number | null): string => (hue === null ? 'conic-gradient(#ffd27a, #8de0b0, #ffd27a)' : `hsl(${hue} 60% 62%)`)

function HuePicker({ label, value, options, onChange }: { label: string; value: number | null; options: { label: string; hue: number | null }[]; onChange: (h: number | null) => void }): React.JSX.Element {
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div className="swatches" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button
            key={o.label}
            role="radio"
            aria-checked={value === o.hue}
            className={`swatch${value === o.hue ? ' on' : ''}`}
            style={{ background: swatch(o.hue) }}
            title={o.label}
            aria-label={o.label}
            onClick={() => onChange(o.hue)}
          />
        ))}
        <input
          className="hue-slider"
          type="range"
          min={0}
          max={360}
          value={value ?? 0}
          aria-label={`${label} hue`}
          onChange={(e) => onChange(Number(e.target.value))}
        />
      </div>
    </div>
  )
}

function Chips<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { id: T; label: string }[]; onChange: (v: T) => void }): React.JSX.Element {
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div className="chips">
        {options.map((o) => (
          <button key={o.id} className={`chip${value === o.id ? ' on' : ''}`} onClick={() => onChange(o.id)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}

/** Appearance + stage controls. Everything applies live and is remembered on this PC. */
export function LookTab(): React.JSX.Element {
  const look = useLook()
  return (
    <div className="look-tab">
      <p className="note">Drag to rotate, right-drag (or choose "Move her") to move her around, scroll to zoom, double-click to switch between full view and close-up.</p>

      <h3>Her</h3>
      <HuePicker label="Hair" value={look.hairHue} options={HAIR} onChange={(hairHue) => setLook({ hairHue })} />
      <HuePicker label="Outfit" value={look.outfitHue} options={OUTFIT} onChange={(outfitHue) => setLook({ outfitHue })} />
      <HuePicker label="Eyes" value={look.eyeHue} options={EYES} onChange={(eyeHue) => setLook({ eyeHue })} />

      <h3>Stage</h3>
      <Chips<ThemeId> label="Background" value={look.theme} options={(Object.keys(THEMES) as ThemeId[]).map((id) => ({ id, label: THEMES[id].label }))} onChange={(theme) => setLook({ theme })} />
      <Chips<LightingId> label="Light" value={look.lighting} options={(Object.keys(LIGHTING) as LightingId[]).map((id) => ({ id, label: LIGHTING[id].label }))} onChange={(lighting) => setLook({ lighting })} />
      <Chips<'rotate' | 'move'>
        label="Drag with mouse"
        value={look.dragMode}
        options={[
          { id: 'rotate', label: 'Rotate her' },
          { id: 'move', label: 'Move her' }
        ]}
        onChange={(dragMode) => setLook({ dragMode })}
      />
      <Chips<'full' | 'bust'>
        label="View"
        value={look.framing}
        options={[
          { id: 'full', label: 'Full body' },
          { id: 'bust', label: 'Close-up' }
        ]}
        onChange={(framing) => setLook({ framing })}
      />

      <label className="check"><input type="checkbox" checked={look.autoRotate} onChange={(e) => setLook({ autoRotate: e.target.checked })} /> Slowly turn around</label>
      <label className="check"><input type="checkbox" checked={look.pedestal} onChange={(e) => setLook({ pedestal: e.target.checked })} /> Show the stand</label>
      <label className="check"><input type="checkbox" checked={look.aura} onChange={(e) => setLook({ aura: e.target.checked })} /> Mood glow (changes colour with her mood)</label>

      <div className="row"><button className="mini" onClick={recenter}>Put her back in the centre</button><button className="mini" onClick={resetLook}>Reset look</button></div>
    </div>
  )
}
