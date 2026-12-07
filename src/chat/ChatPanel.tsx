import { useEffect, useRef, useState } from 'react'
import type { AvatarController } from '../avatar/ElfAvatar'
import { IconHistory, IconSend } from '../components/Icons'
import { ListeningIndicator, PushToTalk } from '../voice/PushToTalk'
import type { VoiceApi } from '../voice/useVoice'
import { HelplineCard } from './HelplineCard'
import type { ChatApi } from './useChat'

export function BubbleList({ chat, className = 'bubbles' }: { chat: ChatApi; className?: string }): React.JSX.Element | null {
  const { bubbles, typing } = chat
  const endRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [bubbles, typing])
  if (bubbles.length === 0 && !typing) return null
  return (
    <div data-interactive className={className}>
      {bubbles.map((b) => (
        <div key={b.id} className={`bubble ${b.role}`}>
          {b.text}
          {b.error?.helpUrl && (
            <button className="link-btn" onClick={() => window.saathi.openExternal(b.error!.helpUrl!)}>
              {b.error.helpLabel ?? 'Help'}
            </button>
          )}
        </div>
      ))}
      {typing && (
        <div className="bubble assistant typing" aria-label="Saathi typing">
          <span /><span /><span />
        </div>
      )}
      <div ref={endRef} />
    </div>
  )
}

export function Composer({ chat, voice, avatar }: { chat: ChatApi; voice: VoiceApi; avatar: React.RefObject<AvatarController | null> }): React.JSX.Element {
  const [text, setText] = useState('')
  const typingTimer = useRef<number>(0)
  useEffect(() => () => window.clearTimeout(typingTimer.current), [])

  const onChange = (v: string): void => {
    setText(v)
    avatar.current?.setUserTyping(true)
    window.clearTimeout(typingTimer.current)
    typingTimer.current = window.setTimeout(() => avatar.current?.setUserTyping(false), 1500)
  }

  const submit = (): void => {
    if (!text.trim() || chat.busy) return
    const t = text
    setText('')
    avatar.current?.setUserTyping(false)
    void chat.send(t)
  }

  return (
    <form
      data-interactive
      className="composer"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <input
        value={text}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Kya chal raha hai? Kuch bhi bolo…"
        maxLength={2000}
        autoComplete="off"
      />
      <PushToTalk voice={voice} disabled={chat.busy} />
      <button type="submit" disabled={chat.busy || !text.trim()} aria-label="Send"><IconSend /></button>
    </form>
  )
}

/** Tappable answers to what she just asked. Hidden while she is replying and after you send anything. */
export function QuickReplies({ chat }: { chat: ChatApi }): React.JSX.Element | null {
  if (chat.busy || chat.quickReplies.length === 0) return null
  return (
    <div data-interactive className="quick">
      {chat.quickReplies.map((q) => (
        <button key={q} type="button" className="quick-chip" onClick={() => void chat.send(q)}>
          {q}
        </button>
      ))}
    </div>
  )
}

/**
 * Her latest reply as a speech bubble (everything since your last message), so the text comes from her
 * instead of a chat log laid over her body. Sits in a reserved strip above the stage.
 */
export function SpeechBubble({ chat }: { chat: ChatApi }): React.JSX.Element | null {
  const { bubbles, typing } = chat
  const lastUser = bubbles.map((b) => b.role).lastIndexOf('user')
  const reply = bubbles.slice(lastUser + 1)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.scrollTo({ top: ref.current.scrollHeight })
  }, [reply.length, typing])
  if (reply.length === 0 && !typing) return null
  return (
    <div data-interactive className="speech" role="status" aria-live="polite">
      <div ref={ref} className="speech-scroll">
      {reply.map((b) => (
        <p key={b.id} className={b.role === 'error' ? 'speech-line error' : 'speech-line'}>
          {b.text}
          {b.error?.helpUrl && (
            <button className="link-btn" onClick={() => window.saathi.openExternal(b.error!.helpUrl!)}>
              {b.error.helpLabel ?? 'Help'}
            </button>
          )}
        </p>
      ))}
      {typing && (
        <span className="typing-dots" aria-label="Saathi typing">
          <span /><span /><span />
        </span>
      )}
      </div>
    </div>
  )
}

/** Input dock under the stage: never overlaps the figure. Popups (history, helpline, mic) open upwards from it. */
export function ChatPanel({ chat, voice, avatar }: { chat: ChatApi; voice: VoiceApi; avatar: React.RefObject<AvatarController | null> }): React.JSX.Element {
  const [history, setHistory] = useState(false)
  return (
    <div className="dock">
      <div className="dock-pop">
        {chat.crisis && <HelplineCard onClose={chat.dismissCrisis} />}
        <ListeningIndicator state={voice.state} />
        {history && <BubbleList chat={chat} className="bubbles history" />}
      </div>
      <div className="quick-slot">
        <QuickReplies chat={chat} />
      </div>
      <div className="dock-row">
        <button
          data-interactive
          type="button"
          className="icon-btn"
          title="Poori baat-cheet dekho"
          aria-label="Show conversation history"
          aria-pressed={history}
          onClick={() => setHistory((v) => !v)}
        >
          <IconHistory />
        </button>
        <Composer chat={chat} voice={voice} avatar={avatar} />
      </div>
    </div>
  )
}
