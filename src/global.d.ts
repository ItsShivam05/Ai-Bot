import type { SaathiApi } from '../shared/types'

declare global {
  interface Window {
    saathi: SaathiApi
  }
}
export {}
