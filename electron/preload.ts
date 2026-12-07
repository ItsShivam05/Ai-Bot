import { contextBridge, ipcRenderer } from 'electron'
import type { CursorUpdate, SaathiApi, VoiceProgress } from '../shared/types'

const api: SaathiApi = {
  getState: () => ipcRenderer.invoke('state:get'),
  acceptOnboarding: () => ipcRenderer.invoke('onboarding:accept'),
  quit: () => ipcRenderer.send('app:quit'),
  hideWindow: () => ipcRenderer.send('window:hide'),
  moveWindowBy: (dx, dy) => ipcRenderer.send('window:move-by', dx, dy),
  setClickThrough: (ignore) => ipcRenderer.send('window:click-through', ignore),
  sendChat: (text) => ipcRenderer.invoke('chat:send', text),
  openExternal: (url) => ipcRenderer.send('app:open-external', url),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setLlmSettings: (s) => ipcRenderer.invoke('settings:set-llm', s),
  setApiKey: (p, k) => ipcRenderer.invoke('secrets:set', p, k),
  clearApiKey: (p) => ipcRenderer.invoke('secrets:clear', p),
  listMemories: () => ipcRenderer.invoke('memories:list'),
  editMemory: (id, text) => ipcRenderer.invoke('memories:edit', id, text),
  deleteMemory: (id) => ipcRenderer.invoke('memories:delete', id),
  deleteAllData: () => ipcRenderer.invoke('data:delete-all'),
  setVoiceSettings: (v) => ipcRenderer.invoke('settings:set-voice', v),
  getVoiceStatus: () => ipcRenderer.invoke('voice:status'),
  installVoice: (id) => ipcRenderer.invoke('voice:install', id),
  onVoiceProgress: (cb) => {
    const handler = (_e: Electron.IpcRendererEvent, p: VoiceProgress): void => cb(p)
    ipcRenderer.on('voice:progress', handler)
    return () => ipcRenderer.removeListener('voice:progress', handler)
  },
  transcribe: (pcm, sampleRate) => ipcRenderer.invoke('voice:transcribe', pcm, sampleRate),
  speak: (text, style) => ipcRenderer.invoke('voice:speak', text, style),
  setMode: (mode) => ipcRenderer.send('window:set-mode', mode),
  onCursor: (cb) => {
    const handler = (_e: Electron.IpcRendererEvent, c: CursorUpdate): void => cb(c)
    ipcRenderer.on('cursor:update', handler)
    return () => ipcRenderer.removeListener('cursor:update', handler)
  }
}

contextBridge.exposeInMainWorld('saathi', api)
