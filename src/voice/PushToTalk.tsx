import { IconMic } from '../components/Icons'
import type { VoiceApi } from './useVoice'

/** Hold to talk. The mic is only open while the button is held. */
export function PushToTalk({ voice, disabled, big }: { voice: VoiceApi; disabled?: boolean; big?: boolean }): React.JSX.Element {
  const { state, begin, finish, cancel } = voice
  const listening = state === 'listening' || state === 'starting'
  const label = state === 'transcribing' ? '…' : <IconMic />
  return (
    <button
      type="button"
      data-interactive
      className={`ptt${big ? ' big' : ''}${listening ? ' live' : ''}`}
      disabled={disabled || state === 'transcribing'}
      title="Dabaye rakho aur bolo (push-to-talk)"
      aria-label={listening ? 'Listening, release to send' : 'Hold to talk'}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        void begin()
      }}
      onPointerUp={() => void finish()}
      onPointerCancel={cancel}
      onKeyDown={(e) => {
        if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
          e.preventDefault()
          void begin()
        }
      }}
      onKeyUp={(e) => {
        if (e.key === ' ' || e.key === 'Enter') void finish()
      }}
    >
      {label}
      {big && <span className="ptt-text">{listening ? 'Sun rahi hoon… chhodo to bhej dun' : state === 'transcribing' ? 'Samajh rahi hoon…' : 'Dabaye rakho aur bolo'}</span>}
    </button>
  )
}

/** Visible whenever the mic is open. */
export function ListeningIndicator({ state }: { state: VoiceApi['state'] }): React.JSX.Element | null {
  if (state !== 'listening' && state !== 'transcribing') return null
  return (
    <div data-interactive className="listening" role="status">
      <span className="rec-dot" />
      {state === 'listening' ? 'Mic on — sun rahi hoon' : 'Samajh rahi hoon…'}
    </div>
  )
}
