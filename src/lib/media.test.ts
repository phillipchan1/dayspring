import { describe, expect, it } from 'vitest'
import {
  formatDuration,
  isVideoExt,
  isVideoFile,
  mediaNoun,
  VIDEO_MAX_BYTES,
  VIDEO_MAX_SECONDS,
  videoExtFor,
  videoMimeForExt,
  videoRefusal,
} from './media'

describe('what is a video', () => {
  it('knows a stored attachment by its extension', () => {
    for (const ext of ['mp4', 'm4v', 'mov', 'webm', 'MOV']) expect(isVideoExt(ext)).toBe(true)
    for (const ext of ['jpg', 'png', 'gif', 'heic', '', null, undefined]) expect(isVideoExt(ext)).toBe(false)
  })

  it('knows a file by its type, its UTI, or its name', () => {
    expect(isVideoFile({ type: 'video/quicktime', name: 'a' })).toBe(true)
    expect(isVideoFile({ type: 'public.mpeg-4', name: '' })).toBe(true)
    expect(isVideoFile({ type: 'com.apple.quicktime-movie' })).toBe(true)
    // A webview that leaves the type empty still has the name.
    expect(isVideoFile({ type: '', name: 'IMG_0412.MOV' })).toBe(true)
    expect(isVideoFile({ type: 'image/jpeg', name: 'IMG_0412.JPG' })).toBe(false)
    expect(isVideoFile({ type: 'image/gif', name: 'loop.gif' })).toBe(false)
  })

  it('stores a clip under an extension it will be served as', () => {
    expect(videoExtFor({ type: 'video/quicktime', name: 'IMG_1.MOV' })).toBe('mov')
    expect(videoExtFor({ type: 'video/mp4', name: 'clip' })).toBe('mp4')
    expect(videoExtFor({ type: 'video/webm', name: 'x.bin' })).toBe('webm')
    // Nothing we serve: an mp4 is what every webview here plays.
    expect(videoExtFor({ type: 'video/3gpp', name: 'old.3gp' })).toBe('mp4')
    expect(videoExtFor({ type: '', name: '' })).toBe('mp4')
  })

  it('serves each extension as its own type', () => {
    expect(videoMimeForExt('mov')).toBe('video/quicktime')
    expect(videoMimeForExt('MP4')).toBe('video/mp4')
    expect(videoMimeForExt('jpg')).toBeUndefined()
  })
})

describe('formatDuration', () => {
  it('writes a length the way a player does', () => {
    expect(formatDuration(7)).toBe('0:07')
    expect(formatDuration(59.6)).toBe('1:00')
    expect(formatDuration(60)).toBe('1:00')
    expect(formatDuration(83)).toBe('1:23')
  })

  it('never says 0:00 for a clip that has some length', () => {
    expect(formatDuration(0.2)).toBe('0:01')
  })

  it('says nothing when it does not know', () => {
    expect(formatDuration(undefined)).toBe('')
    expect(formatDuration(null)).toBe('')
    expect(formatDuration(NaN)).toBe('')
    expect(formatDuration(-3)).toBe('')
  })
})

describe('what is turned away', () => {
  it('keeps a clip within the minute and the size', () => {
    expect(videoRefusal({ bytes: 5_000_000, seconds: 12 })).toBeNull()
    expect(videoRefusal({ bytes: VIDEO_MAX_BYTES, seconds: VIDEO_MAX_SECONDS })).toBeNull()
  })

  it('allows the rounding a recorder does at the limit', () => {
    expect(videoRefusal({ bytes: 1, seconds: VIDEO_MAX_SECONDS + 0.4 })).toBeNull()
  })

  it('says how long a clip may be, and how long this one is', () => {
    const why = videoRefusal({ bytes: 1_000_000, seconds: 95 })
    expect(why).toContain('60 seconds')
    expect(why).toContain('1:35')
  })

  it('says how large, when the length cannot be read', () => {
    const why = videoRefusal({ bytes: VIDEO_MAX_BYTES + 1 })
    expect(why).toContain('40 MB')
    // With no length known, only the size can be judged.
    expect(videoRefusal({ bytes: 1_000 })).toBeNull()
  })
})

describe('mediaNoun', () => {
  it('counts what is there', () => {
    expect(mediaNoun({ photos: 1, videos: 0 })).toBe('1 photo')
    expect(mediaNoun({ photos: 3, videos: 0 })).toBe('3 photos')
    expect(mediaNoun({ photos: 0, videos: 1 })).toBe('1 video')
    expect(mediaNoun({ photos: 2, videos: 2 })).toBe('2 photos and 2 videos')
  })
})
