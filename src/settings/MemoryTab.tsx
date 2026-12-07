import { useEffect, useState } from 'react'
import type { MemoryView } from '../../shared/types'

const moodLabel = (v: number): string => (v < -0.2 ? 'thodi distant 😐' : v < 0 ? 'thodi quiet 🙂' : v > 0.65 ? 'bahut khush 😄' : 'normal 🙂')

/** What Saathi remembers about you, with per-item delete and a full wipe. */
export function MemoryTab(): React.JSX.Element {
  const [v, setV] = useState<MemoryView | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [editing, setEditing] = useState<{ id: number; text: string } | null>(null)

  useEffect(() => {
    void window.saathi.listMemories().then(setV)
  }, [])
  if (!v) return <p className="note">Loading…</p>

  const profile = Object.entries(v.profile)
  return (
    <div>
      <h3>Tumhare baare mein</h3>
      {profile.length ? (
        <p className="note">{profile.map(([k, val]) => `${k}: ${val}`).join(' · ')}</p>
      ) : (
        <p className="note">Abhi kuch nahi pata. Baat karte raho!</p>
      )}
      <p className="note">
        Hindi:English mix ≈ {v.hindiRatio === null ? 'abhi seekh rahi hoon' : `${Math.round(v.hindiRatio * 100)}% Hindi / ${Math.round((1 - v.hindiRatio) * 100)}% English`}
        {v.mood && <> · Mood: {moodLabel(v.mood.value)}{v.mood.reason && ` (${v.mood.reason})`}</>}
      </p>

      {v.core.length > 0 && (
        <>
          <h3>Hamesha yaad ({v.core.length}) — personal/about-me.json se</h3>
          {v.core.map((c) => <p key={c} className="note">• {c}</p>)}
        </>
      )}

      {v.summary && (
        <>
          <h3>Pichli baaton ka summary</h3>
          <p className="note">{v.summary}</p>
        </>
      )}

      <h3>Yaadein ({v.memories.length})</h3>
      {v.memories.length === 0 && <p className="note">Koi yaad save nahi hai.</p>}
      {v.memories.map((m) => (
        <div key={m.id} className="mem-row">
          {editing?.id === m.id ? (
            <input
              autoFocus
              value={editing.text}
              onChange={(e) => setEditing({ id: m.id, text: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void window.saathi.editMemory(m.id, editing.text).then((r) => { setV(r); setEditing(null) })
                if (e.key === 'Escape') setEditing(null)
              }}
            />
          ) : (
            <span>
              <em className={`kind ${m.kind}`}>{m.kind}</em> {m.text}
              {m.asOf && <small className="asof"> (as of {m.asOf})</small>}
            </span>
          )}
          <button className="mini" title="Correct this memory (Enter to save)" aria-label="Edit memory" onClick={() => setEditing({ id: m.id, text: m.text })}>✎</button>
          <button className="mini" title="Delete this memory" aria-label="Delete memory" onClick={() => void window.saathi.deleteMemory(m.id).then(setV)}>✕</button>
        </div>
      ))}

      <h3>Privacy</h3>
      <p className="note">Sab kuch sirf tumhare PC pe hai. Cloud provider on ho to sirf message ka text jaata hai, yaadein nahi.</p>
      {!confirming ? (
        <button className="mini danger" onClick={() => setConfirming(true)}>Delete all my data…</button>
      ) : (
        <div className="confirm">
          <p>Sab delete ho jayega: chat, yaadein, API keys aur settings. App band ho jayega. Pakka?</p>
          <button className="mini danger" onClick={() => void window.saathi.deleteAllData()}>Haan, sab delete karo</button>
          <button className="mini" onClick={() => setConfirming(false)}>Nahi</button>
        </div>
      )}
    </div>
  )
}
