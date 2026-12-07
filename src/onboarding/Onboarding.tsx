import { useState } from 'react'
import { AiBadge } from '../components/AiBadge'

export function Onboarding({ onDone }: { onDone: () => void }): React.JSX.Element {
  const [adult, setAdult] = useState(false)
  const [aiAware, setAiAware] = useState(false)
  const [underage, setUnderage] = useState(false)

  if (underage) {
    return (
      <div className="card">
        <h1>Sorry yaar 🙏</h1>
        <p>Saathi sirf 18+ logon ke liye hai. Jab 18 ke ho jao, tab aana!</p>
        <button className="btn" onClick={() => window.saathi.quit()}>
          Band karo
        </button>
      </div>
    )
  }

  const accept = async (): Promise<void> => {
    await window.saathi.acceptOnboarding()
    onDone()
  }

  return (
    <div className="card">
      <div className="card-head">
        <h1>Namaste! Main Saathi hoon 👋</h1>
        <AiBadge />
      </div>
      <p>Ek chill AI dost jo Hinglish mein baat karta hai aur life ke sawaalon par honest, practical advice deta hai. Shuru karne se pehle teen cheezein:</p>

      <h2>Main ek AI hoon</h2>
      <p>
        Main insaan nahi hoon. Mujhe dost ki tarah baat karne ke liye banaya gaya hai, par main doctor, therapist ya
        kisi real rishte ka replacement nahi hoon. Apne real doston aur family ke saath bhi time bitao.
      </p>

      <h2>Privacy</h2>
      <p>
        Tumhara data sirf tumhare PC pe rehta hai. Agar tum baad mein cloud mode (Groq, Gemini, OpenRouter) chalu karo,
        to tumhare messages ka text sirf usi provider ko bheja jayega jo tumne chuna hai. Default mein local Ollama use
        hota hai, jo kuch bahar nahi bhejta. Mic sirf push-to-talk dabane par chalega. Main tumhari screen ya files
        kabhi nahi dekhunga.
      </p>

      <label className="check">
        <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} />
        Main 18 saal ya usse zyada ka hoon.
      </label>
      <label className="check">
        <input type="checkbox" checked={aiAware} onChange={(e) => setAiAware(e.target.checked)} />
        Main samajhta/samajhti hoon ki Saathi ek AI hai.
      </label>

      <div className="row">
        <button className="btn" disabled={!adult || !aiAware} onClick={() => void accept()}>
          Chalo shuru karein
        </button>
        <button className="btn ghost" onClick={() => setUnderage(true)}>
          Main 18 se kam hoon
        </button>
      </div>
    </div>
  )
}
