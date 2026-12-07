import { useCallback, useEffect, useRef, useState } from 'react'
import type { VoiceStyle } from '../../shared/constants'
import type { ChatError, ChatReply } from '../../shared/types'
import type { AvatarController } from '../avatar/ElfAvatar'
import { speechPlayer, type Playable } from '../voice/player'

export interface Bubble {
  id: number
  role: 'user' | 'assistant' | 'error'
  text: string
  error?: ChatError
}

export interface ChatOptions {
  /** Speak her replies aloud. */
  speak: boolean
  /** Floating mode: bubbles fade away. Call mode keeps the transcript. */
  fade: boolean
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
/** Typing delay like real texting: ~1-3 s depending on length. */
export const typingDelay = (text: string): number => Math.min(3000, Math.max(1000, 500 + text.length * 40))
const FADE_AFTER_MS = 45_000

/** Engine voice if one can speak, otherwise the browser's. Never rejects. */
async function prepareSpeech(text: string, style: VoiceStyle): Promise<Playable> {
  try {
    const r = await window.saathi.speak(text, style)
    if (r.audio) return await speechPlayer.prepare(r.audio)
  } catch {
    /* fall through to the browser voice */
  }
  return speechPlayer.prepareBrowser(text, style)
}

export type ChatApi = ReturnType<typeof useChat>

export function useChat(avatar: React.RefObject<AvatarController | null>, options: ChatOptions) {
  const [bubbles, setBubbles] = useState<Bubble[]>([])
  const [typing, setTyping] = useState(false)
  const [busy, setBusy] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const [crisis, setCrisis] = useState(false)
  const [quickReplies, setQuickReplies] = useState<string[]>([])
  const nextId = useRef(1)
  const fadeTimer = useRef<number>(0)
  /** Bumped by interrupt(): a running reply stops at its next step. */
  const generation = useRef(0)
  const opts = useRef(options)
  opts.current = options

  const push = useCallback((b: Omit<Bubble, 'id'>) => {
    setBubbles((prev) => [...prev, { ...b, id: nextId.current++ }].slice(opts.current.fade ? -8 : -40))
    window.clearTimeout(fadeTimer.current)
    if (opts.current.fade) fadeTimer.current = window.setTimeout(() => setBubbles([]), FADE_AFTER_MS)
  }, [])

  useEffect(() => () => window.clearTimeout(fadeTimer.current), [])
  useEffect(() => {
    if (!options.fade) window.clearTimeout(fadeTimer.current)
  }, [options.fade])

  /** Barge-in: stop talking and drop the rest of the current reply. */
  const interrupt = useCallback(() => {
    generation.current++
    speechPlayer.stop()
    setSpeaking(false)
  }, [])

  const play = useCallback(
    async (reply: ChatReply) => {
      const gen = generation.current
      const speak = opts.current.speak
      // Synthesise every message right away so the next one is ready while the previous is still speaking.
      const audio = speak ? reply.messages.map((t) => prepareSpeech(t, reply.voiceStyle)) : []
      for (const [i, text] of reply.messages.entries()) {
        setTyping(true)
        await Promise.all([sleep(speak ? 600 : typingDelay(text)), audio[i]])
        setTyping(false)
        if (gen !== generation.current) return
        if (i === 0) {
          avatar.current?.setEmotion(reply.emotion, reply.intensity)
          avatar.current?.playGesture(reply.gesture)
        }
        push({ role: 'assistant', text })
        if (speak) {
          setSpeaking(true)
          await (await audio[i]!).play()
          setSpeaking(false)
          if (gen !== generation.current) return
        }
        await sleep(350)
        if (gen !== generation.current) return
      }
      if (!reply.crisis) setQuickReplies(reply.quickReplies ?? [])
    },
    [avatar, push]
  )

  const send = useCallback(
    async (text: string) => {
      const t = text.trim()
      if (!t || busy) return
      interrupt()
      setBusy(true)
      setCrisis(false)
      setQuickReplies([])
      push({ role: 'user', text: t })
      avatar.current?.setThinking(true)
      setTyping(true)
      try {
        const res = await window.saathi.sendChat(t)
        avatar.current?.setThinking(false)
        if (res.ok) {
          if (res.reply.crisis) setCrisis(true)
          await play(res.reply)
        } else {
          setTyping(false)
          push({ role: 'error', text: res.error.message, error: res.error })
        }
      } catch {
        push({ role: 'error', text: 'Kuch gadbad ho gayi, thodi der baad try karo.' })
      } finally {
        avatar.current?.setThinking(false)
        setTyping(false)
        setBusy(false)
        setSpeaking(false)
      }
    },
    [avatar, busy, interrupt, play, push]
  )

  /** Shows a local (non-chat) note, e.g. a microphone problem. */
  const notice = useCallback((text: string) => push({ role: 'error', text }), [push])

  return { bubbles, quickReplies, typing, busy, speaking, crisis, dismissCrisis: () => setCrisis(false), send, interrupt, notice }
}
