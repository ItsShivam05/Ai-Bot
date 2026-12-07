import { app, safeStorage } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'

/**
 * API keys, encrypted with Electron safeStorage (Windows DPAPI). Never logged; the
 * renderer can set/clear keys and ask whether one exists, but can never read one back.
 */
type Store = Record<string, string> // name -> base64 ciphertext

const file = (): string => join(app.getPath('userData'), 'secrets.json')

function read(): Store {
  try {
    return existsSync(file()) ? (JSON.parse(readFileSync(file(), 'utf8')) as Store) : {}
  } catch {
    return {}
  }
}

function write(s: Store): void {
  mkdirSync(app.getPath('userData'), { recursive: true })
  writeFileSync(file(), JSON.stringify(s))
}

export async function setSecret(name: string, value: string): Promise<void> {
  if (!(await safeStorage.isAsyncEncryptionAvailable())) throw new Error('Secure storage is not available on this system')
  write({ ...read(), [name]: (await safeStorage.encryptStringAsync(value)).toString('base64') })
}

export async function getSecret(name: string): Promise<string | null> {
  const c = read()[name]
  if (!c) return null
  try {
    return (await safeStorage.decryptStringAsync(Buffer.from(c, 'base64'))).result
  } catch {
    return null
  }
}

export const hasSecret = (name: string): boolean => read()[name] !== undefined

export function clearSecret(name: string): void {
  const s = read()
  delete s[name]
  write(s)
}

export function wipeSecrets(): void {
  rmSync(file(), { force: true })
}
