import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChatApi } from '../chat/useChat'
import { PushToTalkRecorder } from './recorder'

export type VoiceState = 'idle' | 'starting' | 'listening' | 'transcribing'

const MIN_SECONDS = 0.4

function micMessage(e: unknown): string {
  const name = e instanceof DOMException ? e.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Mic ki permission nahi mili. Windows Settings → Privacy → Microphone mein allow karo.'
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'Mic nahi mila. Koi microphone connect karke dobara try karo.'
  return 'Mic start nahi ho paya. Ek baar phir try karo.'
}

/**
 * Push-to-talk. The mic is open only between begin() and finish()/cancel() and is also released if the
 * window loses focus. Nothing is recorded at any other time.
 */
export function useVoice(chat: ChatApi) {
  const [state, setState] = useState<VoiceState>('idle')
  const stateRef = useRef<VoiceState>('idle')
  const chatRef = useRef(chat)
  chatRef.current = chat
  const wantStop = useRef(false)

  const set = useCallback((s: VoiceState) => {
    stateRef.current = s
    setState(s)
  }, [])

  const finishRef = useRef<() => Promise<void>>(async () => {})
  const recorder = useRef<PushToTalkRecorder | null>(null)
  if (!recorder.current) recorder.current = new PushToTalkRecorder(() => void finishRef.current())

  const begin = useCallback(async () => {
    if (stateRef.current !== 'idle' || chatRef.current.busy) return
    wantStop.current = false
    chatRef.current.interrupt() // barge-in
    set('starting')
    try {
      await recorder.current!.start()
    } catch (e) {
      set('idle')
      chatRef.current.notice(micMessage(e))
      return
    }
    if (wantStop.current) {
      // Released before the mic was ready.
      recorder.current!.cancel()
      set('idle')
      return
    }
    set('listening')
  }, [set])

  const finish = useCallback(async () => {
    wantStop.current = true
    if (stateRef.current !== 'listening') return
    const rec = recorder.current!.stop()
    if (!rec || rec.seconds < MIN_SECONDS) {
      set('idle')
      if (rec) chatRef.current.notice('Bahut chhota tha, bolte waqt button dabaye rakho.')
      return
    }
    set('transcribing')
    try {
      const buf = rec.pcm.buffer.slice(rec.pcm.byteOffset, rec.pcm.byteOffset + rec.pcm.byteLength) as ArrayBuffer
      const res = await window.saathi.transcribe(buf, rec.sampleRate)
      set('idle')
      if (!res.ok) chatRef.current.notice(res.message)
      else if (!res.text.trim()) chatRef.current.notice('Kuch sunai nahi diya, dobara bolo?')
      else void chatRef.current.send(res.text)
    } catch {
      set('idle')
      chatRef.current.notice('Awaaz samajh nahi aayi, ek baar phir try karo.')
    }
  }, [set])
  finishRef.current = finish

  const cancel = useCallback(() => {
    wantStop.current = true
    recorder.current!.cancel()
    if (stateRef.current !== 'transcribing') set('idle')
  }, [set])

  // Never keep listening in the background.
  useEffect(() => {
    const onBlur = (): void => {
      if (stateRef.current === 'listening' || stateRef.current === 'starting') cancel()
    }
    window.addEventListener('blur', onBlur)
    const rec = recorder.current
    return () => {
      window.removeEventListener('blur', onBlur)
      rec?.cancel()
    }
  }, [cancel])

  return { state, begin, finish, cancel }
}

export type VoiceApi = ReturnType<typeof useVoice>
