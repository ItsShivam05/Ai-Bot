import { useCallback, useEffect, useRef, useState } from 'react'
import type { AppMode, AppState, VoiceSettings } from '../shared/types'
import type { AvatarController } from './avatar/ElfAvatar'
import { useChat } from './chat/useChat'
import { CallMode } from './modes/CallMode'
import { FloatingMode } from './modes/FloatingMode'
import { Onboarding } from './onboarding/Onboarding'
import { useVoice } from './voice/useVoice'

export function App(): React.JSX.Element | null {
  const [state, setState] = useState<AppState | null>(null)

  useEffect(() => {
    void window.saathi.getState().then(setState)
  }, [])

  if (!state) return null
  if (!state.onboardingAccepted) {
    return <Onboarding onDone={() => setState({ ...state, onboardingAccepted: true })} />
  }
  return <Main modelPath={state.modelPath} />
}

/** Chat + voice live here so the conversation survives switching between floating and call mode. */
function Main({ modelPath }: { modelPath: string }): React.JSX.Element {
  const avatarRef = useRef<AvatarController | null>(null)
  const [mode, setMode] = useState<AppMode>('floating')
  const [voiceSettings, setVoiceSettings] = useState<VoiceSettings | null>(null)

  const reloadSettings = useCallback(() => {
    void window.saathi.getSettings().then((s) => setVoiceSettings(s.voice))
  }, [])
  useEffect(reloadSettings, [reloadSettings])

  const speakReplies = voiceSettings?.speakReplies ?? false
  const chat = useChat(avatarRef, { speak: mode === 'call' || speakReplies, fade: mode === 'floating' })
  const voice = useVoice(chat)

  const changeMode = (m: AppMode): void => {
    chat.interrupt()
    voice.cancel()
    window.saathi.setMode(m)
    setMode(m)
  }

  const toggleSpeak = (): void => {
    if (!voiceSettings) return
    if (speakReplies) chat.interrupt()
    const next = { ...voiceSettings, speakReplies: !speakReplies }
    setVoiceSettings(next)
    void window.saathi.setVoiceSettings(next).then((s) => setVoiceSettings(s.voice))
  }

  return mode === 'call' ? (
    <CallMode modelPath={modelPath} avatarRef={avatarRef} chat={chat} voice={voice} onEnd={() => changeMode('floating')} />
  ) : (
    <FloatingMode
      modelPath={modelPath}
      avatarRef={avatarRef}
      chat={chat}
      voice={voice}
      speakReplies={speakReplies}
      onToggleSpeak={toggleSpeak}
      onCall={() => changeMode('call')}
      onSettingsClosed={reloadSettings}
    />
  )
}
