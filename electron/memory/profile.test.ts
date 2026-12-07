import { describe, expect, it } from 'vitest'
import { extractProfile } from './profile'

describe('extractProfile', () => {
  it.each([
    ['mera naam satyam hai', 'Satyam'],
    ['hi, my name is Riya', 'Riya'],
    ['mera naam hai Aman', 'Aman'],
    ['call me Kunal pls', 'Kunal']
  ])('%s', (t, name) => expect(extractProfile(t)).toEqual({ name }))
  it('ignores non-names and unrelated text', () => {
    expect(extractProfile('mera naam nahi hai yaha')).toEqual({})
    expect(extractProfile('aaj kya khaya')).toEqual({})
  })
})
