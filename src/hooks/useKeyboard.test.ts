import { describe, expect, it } from 'vitest'
import { keyboardInset } from './useKeyboard'

// Measured on an iPhone Duo, open wide (iOS 27.3).
describe('keyboardInset', () => {
  it('is the keyboard when the page sits still', () => {
    expect(keyboardInset(669, { height: 405, offsetTop: 0 })).toBe(264)
  })

  it('counts a panned page once: innerHeight said 565 here, and the bar vanished', () => {
    expect(keyboardInset(669, { height: 405, offsetTop: 104 })).toBe(160)
  })

  it('is never negative', () => {
    expect(keyboardInset(669, { height: 700, offsetTop: 0 })).toBe(0)
  })
})
