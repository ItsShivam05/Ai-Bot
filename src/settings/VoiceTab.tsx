import { useEffect, useState } from 'react'
import type { SettingsView, SttProviderId, TtsProviderId, VoiceComponentId, VoiceProgress, VoiceStatus } from '../../shared/types'

const STT_LABELS: Record<SttProviderId, string> = { whisper: 'Whisper (local, free)', sarvam: 'Sarvam Saaras (cloud, own key)' }
const TTS_LABELS: Record<TtsProviderId, string> = { gemini: 'Gemini (cloud, free key, most natural)', sarvam: 'Sarvam Bulbul (cloud, own key)', piper: 'Piper (local, free)' }
const ALL_STT: SttProviderId[] = ['whisper', 'sarvam']
const ALL_TTS: TtsProviderId[] = ['gemini', 'sarvam', 'piper']

function Order<T extends string>({ all, order, labels, onChange }: { all: T[]; order: T[]; labels: Record<T, string>; onChange: (o: T[]) => void }): React.JSX.Element {
  const move = (i: number, d: number): void => {
    const next = [...order]
    const [item] = next.splice(i, 1)
    next.splice(i + d, 0, item!)
    onChange(next)
  }
  return (
    <>
      {order.map((id, i) => (
        <div key={id} className="prov-row">
          <span>{i + 1}. {labels[id]}</span>
          <button className="mini" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
          <button className="mini" disabled={i === order.length - 1} onClick={() => move(i, 1)}>↓</button>
          <button className="mini" onClick={() => onChange(order.filter((p) => p !== id))}>off</button>
        </div>
      ))}
      {all.filter((id) => !order.includes(id)).map((id) => (
        <div key={id} className="prov-row dim">
          <span>{labels[id]} (off)</span>
          <button className="mini" onClick={() => onChange([...order, id])}>on</button>
        </div>
      ))}
    </>
  )
}

export function VoiceTab({ s, setS }: { s: SettingsView; setS: (s: SettingsView) => void }): React.JSX.Element {
  const [status, setStatus] = useState<VoiceStatus | null>(null)
  const [progress, setProgress] = useState<Record<string, VoiceProgress>>({})
  const [key, setKey] = useState('')
  const [gkey, setGkey] = useState('')
  const v = s.voice

  useEffect(() => {
    void window.saathi.getVoiceStatus().then(setStatus)
    return window.saathi.onVoiceProgress((p) => setProgress((prev) => ({ ...prev, [p.id]: p })))
  }, [])

  const save = async (next: SettingsView['voice']): Promise<void> => setS(await window.saathi.setVoiceSettings(next))
  const install = async (id: VoiceComponentId): Promise<void> => {
    setProgress((p) => ({ ...p, [id]: { id, stage: 'download', received: 0, total: 0 } }))
    setStatus(await window.saathi.installVoice(id))
  }
  const pct = (p?: VoiceProgress): string => (p && p.total > 0 ? ` ${Math.round((p.received / p.total) * 100)}%` : '')

  return (
    <>
      <h3>Awaaz</h3>
      <label className="check">
        <input type="checkbox" checked={v.speakReplies} onChange={(e) => void save({ ...v, speakReplies: e.target.checked })} />
        Replies bolke sunao (call mode mein hamesha)
      </label>

      <h3>Voice engines (free, local)</h3>
      {status?.components.map((c) => {
        const p = progress[c.id]
        const busy = p?.stage === 'download' || p?.stage === 'extract'
        return (
          <div key={c.id} className="prov-row">
            <span>{c.label} <small>({c.sizeMB} MB)</small></span>
            {c.installed ? (
              <span className="ok">installed ✓</span>
            ) : (
              <button className="mini" disabled={busy} onClick={() => void install(c.id)}>
                {busy ? `${p!.stage}…${pct(p)}` : p?.stage === 'error' ? 'retry' : 'install'}
              </button>
            )}
          </div>
        )
      })}
      {Object.values(progress).filter((p) => p.stage === 'error').map((p) => (
        <p key={p.id} className="note">Install fail: {p.error ?? 'unknown error'}</p>
      ))}

      <h3>Speech to text order</h3>
      <Order all={ALL_STT} order={v.sttOrder} labels={STT_LABELS} onChange={(sttOrder) => void save({ ...v, sttOrder })} />
      <h3>Text to speech order</h3>
      <Order all={ALL_TTS} order={v.ttsOrder} labels={TTS_LABELS} onChange={(ttsOrder) => void save({ ...v, ttsOrder })} />
      <p className="note">Dono fail hone par browser ki apni voice use hoti hai.</p>

      <h3>Gemini API key (free, best voice) {s.hasKey.gemini && <span className="ok">saved ✓</span>}</h3>
      <div className="prov-row">
        <input type="password" value={gkey} onChange={(e) => setGkey(e.target.value)} placeholder={s.hasKey.gemini ? '•••••••• (replace)' : 'AIza…'} />
        <button className="mini" disabled={!gkey.trim()} onClick={() => { void window.saathi.setApiKey('gemini', gkey).then(setS); setGkey('') }}>save</button>
        {s.hasKey.gemini && <button className="mini" onClick={() => void window.saathi.clearApiKey('gemini').then(setS)}>remove</button>}
      </div>
      <label>Gemini voice (try Leda, Aoede, Kore, Zephyr, Sulafat)
        <input defaultValue={v.geminiVoice} onBlur={(e) => void save({ ...v, geminiVoice: e.target.value })} />
      </label>
      <p className="note">
        <button className="link-btn" onClick={() => window.saathi.openExternal('https://aistudio.google.com/apikey')}>Free key lo (Google AI Studio)</button>
      </p>

      <h3>Sarvam API key (optional) {s.hasKey.sarvam && <span className="ok">saved ✓</span>}</h3>
      <div className="prov-row">
        <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={s.hasKey.sarvam ? '•••••••• (replace)' : 'Sarvam key'} />
        <button className="mini" disabled={!key.trim()} onClick={() => { void window.saathi.setApiKey('sarvam', key).then(setS); setKey('') }}>save</button>
        {s.hasKey.sarvam && <button className="mini" onClick={() => void window.saathi.clearApiKey('sarvam').then(setS)}>remove</button>}
      </div>
      <label>Sarvam speaker
        <input defaultValue={v.sarvamSpeaker} onBlur={(e) => void save({ ...v, sarvamSpeaker: e.target.value })} />
      </label>
      <label>Piper voice
        <input defaultValue={v.piperVoice} onBlur={(e) => void save({ ...v, piperVoice: e.target.value })} />
      </label>
      <p className="note">
        Mic sirf tab on hota hai jab tum button dabaye rakhte ho. Sarvam on rakhne par bola hua / likha text Sarvam ko bheja jaata hai; local engines sab kuch is PC par rakhte hain.
      </p>
    </>
  )
}
