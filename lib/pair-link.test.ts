/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from 'vitest'
import { forgetPairCode, pairCodeFrom } from './pair-link'

afterEach(() => window.history.replaceState(null, '', '/'))

describe('the one-time code in a link', () => {
  it('is read from the fragment, and only from there', () => {
    expect(pairCodeFrom('#pair=abc')).toBe('abc')
    expect(pairCodeFrom('#record=x&pair=abc')).toBe('abc')
    expect(pairCodeFrom('')).toBeNull()
    expect(pairCodeFrom('#pair=')).toBeNull()
  })

  it('leaves the address bar without touching the rest', () => {
    window.history.replaceState(null, '', '/0xabc?q=1#record=x&pair=abc')
    forgetPairCode()
    expect(window.location.pathname + window.location.search + window.location.hash).toBe('/0xabc?q=1#record=x')
  })
})
