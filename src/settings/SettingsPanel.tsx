import { useEffect, useState } from 'react'
import { IconClose } from '../components/Icons'
import { PROVIDER_IDS, type ProviderId } from '../../shared/constants'
import type { SettingsView } from '../../shared/types'
import { LookTab } from './LookTab'
import { MemoryTab } from './MemoryTab'
import { VoiceTab } from './VoiceTab'

const LABELS: Record<ProviderId, string> = { ollama: 'Ollama (local)', groq: 'Groq (cloud, free key)' }

/** Minimal Phase 2 settings: provider order, models, Groq key. The full settings page lands in Phase 5. */
export function SettingsPanel({ onClose, initialTab = 'providers' }: { onClose: () => void; initialTab?: 'look' | 'providers' | 'voice' | 'memory' }): React.JSX.Element | null {
  const [s, setS] = useState<SettingsView | null>(null)
  const [key, setKey] = useState('')
  const [tab, setTab] = useState<'look' | 'providers' | 'voice' | 'memory'>(initialTab)

  useEffect(() => {
    void window.saathi.getSettings().then(setS)
  }, [])
  if (!s) return null

  const order = s.llm.providerOrder
  const save = async (llm: SettingsView['llm']): Promise<void> => setS(await window.saathi.setLlmSettings(llm))
  const move = (i: number, d: number): void => {
    const next = [...order]
    const [item] = next.splice(i, 1)
    next.splice(i + d, 0, item!)
    void save({ ...s.llm, providerOrder: next })
  }
  const toggle = (id: ProviderId): void =>
    void save({ ...s.llm, providerOrder: order.includes(id) ? order.filter((p) => p !== id) : [...order, id] })

  return (
    <div data-interactive className="settings">
      <div className="settings-head">
        <strong>Settings</strong>
        <button className="icon-btn" onClick={onClose} aria-label="Close settings"><IconClose /></button>
      </div>

      <div className="tabs">
        <button className={tab === 'look' ? 'tab on' : 'tab'} onClick={() => setTab('look')}>Look</button>
        <button className={tab === 'providers' ? 'tab on' : 'tab'} onClick={() => setTab('providers')}>Providers</button>
        <button className={tab === 'voice' ? 'tab on' : 'tab'} onClick={() => setTab('voice')}>Voice</button>
        <button className={tab === 'memory' ? 'tab on' : 'tab'} onClick={() => setTab('memory')}>Memory</button>
      </div>

      {tab === 'look' ? <LookTab /> : tab === 'memory' ? <MemoryTab /> : tab === 'voice' ? <VoiceTab s={s} setS={setS} /> : (<>
      <h3>Provider order</h3>
      {order.map((id, i) => (
        <div key={id} className="prov-row">
          <span>{i + 1}. {LABELS[id]}</span>
          <button className="mini" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
          <button className="mini" disabled={i === order.length - 1} onClick={() => move(i, 1)}>↓</button>
          <button className="mini" onClick={() => toggle(id)}>off</button>
        </div>
      ))}
      {PROVIDER_IDS.filter((id) => !order.includes(id)).map((id) => (
        <div key={id} className="prov-row dim">
          <span>{LABELS[id]} (off)</span>
          <button className="mini" onClick={() => toggle(id)}>on</button>
        </div>
      ))}

      <h3>Models</h3>
      <label>Ollama model
        <input defaultValue={s.llm.ollamaModel} onBlur={(e) => void save({ ...s.llm, ollamaModel: e.target.value })} />
      </label>
      <label>Groq model
        <input defaultValue={s.llm.groqModel} onBlur={(e) => void save({ ...s.llm, groqModel: e.target.value })} />
      </label>

      <label>Embedding model (memory search)
        <input defaultValue={s.llm.embedModel} onBlur={(e) => void save({ ...s.llm, embedModel: e.target.value })} />
      </label>

      <h3>Groq API key {s.hasKey.groq && <span className="ok">saved ✓</span>}</h3>
      <div className="prov-row">
        <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={s.hasKey.groq ? '•••••••• (replace)' : 'gsk_…'} />
        <button className="mini" disabled={!key.trim()} onClick={() => { void window.saathi.setApiKey('groq', key).then(setS); setKey('') }}>save</button>
        {s.hasKey.groq && <button className="mini" onClick={() => void window.saathi.clearApiKey('groq').then(setS)}>remove</button>}
      </div>
      <p className="note">
        Key Windows ke secure storage mein encrypt hoti hai. Groq on rakhne par tumhare messages ka text Groq ko bheja jaata hai.{' '}
        <button className="link-btn" onClick={() => window.saathi.openExternal('https://console.groq.com/keys')}>Free key lo</button>
      </p>
      </>)}
    </div>
  )
}
