import { useEffect, useState } from 'react'
import type { AvatarController } from '../avatar/ElfAvatar'
import { useAvatar } from '../avatar/useAvatar'
import { THEMES, useLook } from '../avatar/look'
import { BubbleList, Composer, QuickReplies } from '../chat/ChatPanel'
import { HelplineCard } from '../chat/HelplineCard'
import type { ChatApi } from '../chat/useChat'
import { AiBadge } from '../components/AiBadge'
import { IconSliders } from '../components/Icons'
import { LookTab } from '../settings/LookTab'
import { ListeningIndicator, PushToTalk } from '../voice/PushToTalk'
import type { VoiceApi } from '../voice/useVoice'

interface Props {
  modelPath: string
  avatarRef: React.RefObject<AvatarController | null>
  chat: ChatApi
  voice: VoiceApi
  onEnd: () => void
}

const isTyping = (el: EventTarget | null): boolean =>
  el instanceof HTMLElement && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)

/** Full-window "call": big character, live transcript, hold the big button (or Space) to talk. Always speaks. */
export function CallMode({ modelPath, avatarRef, chat, voice, onEnd }: Props): React.JSX.Element {
  const { canvasRef, error, loading } = useAvatar(modelPath, false, avatarRef)
  const look = useLook()
  const [showLook, setShowLook] = useState(false)
  const { begin, finish } = voice

  // Space = push-to-talk, but never while typing in the text box.
  useEffect(() => {
    const down = (e: KeyboardEvent): void => {
      if (e.code === 'Space' && !e.repeat && !isTyping(e.target) && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault()
        void begin()
      }
    }
    const up = (e: KeyboardEvent): void => {
      if (e.code === 'Space' && !isTyping(e.target) && !(e.target instanceof HTMLButtonElement)) void finish()
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [begin, finish])

  const status = voice.state === 'listening' ? 'Sun rahi hoon…' : voice.state === 'transcribing' ? 'Samajh rahi hoon…' : chat.speaking ? 'Bol rahi hoon…' : chat.busy ? 'Soch rahi hoon…' : 'Dabaye rakho ya Space dabake bolo'

  return (
    <div className="call" style={{ background: THEMES[look.theme].css }}>
      <div className="call-top">
        <AiBadge />
        <span className="call-status">{status}</span>
        <button className="icon-btn" title="Customize look" aria-label="Customize look" aria-pressed={showLook} onClick={() => setShowLook((v) => !v)}><IconSliders /></button>
        <button className="end-call" onClick={onEnd}>Call khatam</button>
      </div>
      <div className="call-stage">
        <canvas ref={canvasRef} className="avatar-canvas" />
        {loading && !error && <div className="loading" role="status"><span className="spinner" /> Tayyar ho rahi hoon…</div>}
        {error && <div className="model-error">Model load nahi hua: {error}</div>}
        {showLook && <div className="drawer"><div className="settings-head"><strong>Customize</strong></div><LookTab /></div>}
      </div>
      <div className="call-bottom">
        {chat.crisis && <HelplineCard onClose={chat.dismissCrisis} />}
        <ListeningIndicator state={voice.state} />
        <QuickReplies chat={chat} />
        <BubbleList chat={chat} className="bubbles call-transcript" />
        <div className="call-controls">
          <PushToTalk voice={voice} disabled={chat.busy} big />
        </div>
        <Composer chat={chat} voice={voice} avatar={avatarRef} />
      </div>
    </div>
  )
}
