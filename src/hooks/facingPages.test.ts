import { describe, expect, it } from 'vitest'
import { FACING_PAGES_QUERY } from './useMediaQuery'

/** The query, read back as numbers, so the devices below are checked against it. */
const limit = (name: string) => Number(new RegExp(`\\(${name}: (\\d+)px\\)`).exec(FACING_PAGES_QUERY)?.[1])
const faces = (w: number, h: number) =>
  w >= limit('min-width') && w <= limit('max-width') && h >= limit('min-height') && w >= h

describe('facing pages', () => {
  it('is an iPhone Duo opened wide, and only that', () => {
    expect(faces(951, 669)).toBe(true)
    expect(faces(669, 951)).toBe(false) // turned upright
    expect(faces(466, 678)).toBe(false) // closed
    expect(faces(956, 440)).toBe(false) // the largest iPhone on its side
    expect(faces(1024, 768)).toBe(false) // the narrowest full-size iPad
    expect(faces(1133, 744)).toBe(false) // iPad mini
  })

  it('never applies beside a cursor', () => {
    expect(FACING_PAGES_QUERY).toContain('(pointer: coarse)')
  })
})
