import { useRef, useState } from 'react'
import type { AvatarController } from '../avatar/ElfAvatar'
import { useAvatar } from '../avatar/useAvatar'
import { setLook, useLook } from '../avatar/look'
import { ChatPanel, SpeechBubble } from '../chat/ChatPanel'
import type { ChatApi } from '../chat/useChat'
import { AiBadge } from '../components/AiBadge'
import { IconClose, IconGear, IconGrip, IconMove, IconMute, IconPhone, IconSliders, IconVolume } from '../components/Icons'
import { SettingsPanel } from '../settings/SettingsPanel'
import type { VoiceApi } from '../voice/useVoice'

interface Props {
  modelPath: string
  avatarRef: React.RefObject<AvatarController | null>
  chat: ChatApi
  voice: VoiceApi
  speakReplies: boolean
  onToggleSpeak: () => void
  onCall: () => void
  /** Settings may change voice settings; App re-reads them on close. */
  onSettingsClosed: () => void
}

/**
 * Floating companion: transparent window, click-through except over the figure and the small
 * controls (anything with data-interactive). Drag the figure to rotate her; drag the grip to move the window.
 */
export function FloatingMode({ modelPath, avatarRef, chat, voice, speakReplies, onToggleSpeak, onCall, onSettingsClosed }: Props): React.JSX.Element {
  const { canvasRef, error, loading } = useAvatar(modelPath, true, avatarRef)
  const [panel, setPanel] = useState<null | 'look' | 'providers'>(null)
  const look = useLook()
  const grip = useRef<{ x: number; y: number } | null>(null)

  const toggle = (p: 'look' | 'providers'): void => setPanel((cur) => (cur === p ? null : p))

  return (
    <div className="floating">
      <div className="floating-top">
        <AiBadge />
        <button
          data-interactive
          className="icon-btn grip"
          title="Window ko khiskao"
          aria-label="Drag to move window"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            grip.current = { x: e.screenX, y: e.screenY }
          }}
          onPointerMove={(e) => {
            if (!grip.current) return
            window.saathi.moveWindowBy(e.screenX - grip.current.x, e.screenY - grip.current.y)
            grip.current = { x: e.screenX, y: e.screenY }
          }}
          onPointerUp={() => (grip.current = null)}
          onPointerCancel={() => (grip.current = null)}
        >
          <IconGrip />
        </button>
        <button data-interactive className="icon-btn" title="Call mode" aria-label="Call mode" onClick={onCall}>
          <IconPhone />
        </button>
        <button
          data-interactive
          className="icon-btn"
          title={speakReplies ? 'Awaaz on (band karne ke liye click)' : 'Awaaz off (on karne ke liye click)'}
          aria-label={speakReplies ? 'Turn voice off' : 'Turn voice on'}
          aria-pressed={speakReplies}
          onClick={onToggleSpeak}
        >
          {speakReplies ? <IconVolume /> : <IconMute />}
        </button>
        <button
          data-interactive
          className="icon-btn"
          title={look.dragMode === 'move' ? 'Move mode: drag to move her (click for rotate)' : 'Rotate mode: drag to turn her (click for move)'}
          aria-label="Toggle move mode"
          aria-pressed={look.dragMode === 'move'}
          onClick={() => setLook({ dragMode: look.dragMode === 'move' ? 'rotate' : 'move' })}
        >
          <IconMove />
        </button>
        <button data-interactive className="icon-btn" title="Customize look" aria-label="Customize look" aria-pressed={panel === 'look'} onClick={() => toggle('look')}>
          <IconSliders />
        </button>
        <button data-interactive className="icon-btn" title="Settings" aria-label="Settings" aria-pressed={panel === 'providers'} onClick={() => toggle('providers')}>
          <IconGear />
        </button>
        <button data-interactive className="icon-btn" title="Chhupao (Ctrl+Shift+Space)" aria-label="Hide" onClick={() => window.saathi.hideWindow()}>
          <IconClose />
        </button>
      </div>
      <div className="speech-zone">
        <SpeechBubble chat={chat} />
      </div>
      <div className="stage">
        <canvas ref={canvasRef} className="avatar-canvas" />
        {loading && !error && (
          <div className="loading" role="status">
            <span className="spinner" /> Tayyar ho rahi hoon…
          </div>
        )}
      </div>
      {panel ? (
        <SettingsPanel
          key={panel}
          initialTab={panel}
          onClose={() => {
            setPanel(null)
            onSettingsClosed()
          }}
        />
      ) : (
        <ChatPanel chat={chat} voice={voice} avatar={avatarRef} />
      )}
      {error && (
        <div data-interactive className="model-error">
          Model load nahi hua: {error}
          <br />
          <small>Check assets/characters/elf/ (elf.obj + 4 PNG textures).</small>
        </div>
      )}
    </div>
  )
}
