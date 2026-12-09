import { describe, expect, it } from 'vitest'
import { fitWithin, isNearBlack, lumaOf, posterTime, posterTimes } from './videoPoster'

describe('a clip that opens on black', () => {
  it('tries the middle of the clip when there is room for a second look', () => {
    expect(posterTimes(12)).toEqual([1, 6])
    expect(posterTimes(2)).toEqual([0.5, 1])
  })

  it('looks once when the clip is too short or its length unknown', () => {
    expect(posterTimes(0.4)).toEqual([0.1])
    expect(posterTimes(0)).toEqual([0])
    expect(posterTimes(NaN)).toEqual([0])
  })

  it('knows black from a dark scene', () => {
    expect(isNearBlack('#000000')).toBe(true)
    expect(isNearBlack('#0a0a0a')).toBe(true)
    expect(isNearBlack('#1b1713')).toBe(false)
    expect(isNearBlack('#8a6bc0')).toBe(false)
  })

  it('reads no colour as no light', () => {
    expect(lumaOf(undefined)).toBe(0)
    expect(lumaOf('nonsense')).toBe(0)
    expect(lumaOf('#ffffff')).toBeCloseTo(255)
  })
})

describe('where the poster is taken', () => {
  it('a moment in, past a fade-up from black', () => {
    expect(posterTime(60)).toBe(1)
    expect(posterTime(12)).toBe(1)
  })

  it('a short clip is taken a quarter of the way in, not at its end', () => {
    expect(posterTime(2)).toBe(0.5)
    expect(posterTime(0.4)).toBeCloseTo(0.1)
  })

  it('the first frame when the length is unknown', () => {
    expect(posterTime(0)).toBe(0)
    expect(posterTime(NaN)).toBe(0)
    expect(posterTime(Infinity)).toBe(0)
  })
})

describe('the size a frame is drawn at', () => {
  it('draws a large frame whole, longest edge capped', () => {
    expect(fitWithin(3840, 2160, 1400)).toEqual({ w: 1400, h: 788 })
    expect(fitWithin(1080, 1920, 1400)).toEqual({ w: 788, h: 1400 })
  })

  it('never enlarges one', () => {
    expect(fitWithin(640, 360, 1400)).toEqual({ w: 640, h: 360 })
  })

  it('never draws nothing', () => {
    expect(fitWithin(1, 4000, 1400)).toEqual({ w: 1, h: 1400 })
  })
})
