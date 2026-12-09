import { describe, expect, it } from 'vitest'
import {
  ATTACHMENT_REF_RE,
  extFromImageFile,
  formatAttachmentMarkdown,
  PermanentUploadError,
} from './attachments'
import { classifySyncError } from './syncError'
import { replacePendingRef } from './attachmentQueue'
import { pagePhotos } from '@/features/pages/pagePhotos'
import { isMediaFile, maxBytesFor, IMAGE_MAX_BYTES } from '@/editor/attachmentInsert'
import { VIDEO_MAX_BYTES } from './media'

const HASH = 'b'.repeat(64)
const PENDING = '33333333-3333-3333-3333-333333333333'

const file = (name: string, type: string, size = 10) =>
  new File([new Uint8Array(size)], name, { type })

describe('a video is a photo’s line in the text', () => {
  it('uses the same ref, so nothing about a page’s text changes', () => {
    const line = formatAttachmentMarkdown(HASH, 'mov', 'Her first steps')
    expect(line).toBe(`![Her first steps](attachment:${HASH}.mov)`)
    ATTACHMENT_REF_RE.lastIndex = 0
    const m = ATTACHMENT_REF_RE.exec(line)
    // The pattern is shared and global; leave it as it was found.
    ATTACHMENT_REF_RE.lastIndex = 0
    expect(m?.[2]).toBe(HASH)
    expect(m?.[3]).toBe('mov')
  })

  it('is counted among a page’s photos, with its caption', () => {
    const body = `Morning.\n\n![First steps](attachment:${HASH}.mp4)\n\n![](attachment:${'c'.repeat(64)}.jpg)`
    const found = pagePhotos(body)
    expect(found.map((p) => p.ext)).toEqual(['mp4', 'jpg'])
    expect(found[0]!.caption).toBe('First steps')
  })

  it('replaces its placeholder like a photo’s, keeping the caption', () => {
    const body = `![On the shore](attachment-pending:${PENDING})`
    expect(replacePendingRef(body, PENDING, { hash: HASH, ext: 'mov' })).toBe(
      `![On the shore](attachment:${HASH}.mov)`,
    )
  })
})

describe('what is stored under', () => {
  it('names a clip by what it is', () => {
    expect(extFromImageFile(file('IMG_0412.MOV', 'video/quicktime'))).toBe('mov')
    expect(extFromImageFile(file('clip', 'video/mp4'))).toBe('mp4')
    expect(extFromImageFile(file('old.3gp', 'video/3gpp'))).toBe('mp4')
  })

  it('still names a photo as it did', () => {
    expect(extFromImageFile(file('a.PNG', 'image/png'))).toBe('png')
    expect(extFromImageFile(file('photo', 'image/jpeg'))).toBe('jpg')
  })
})

describe('what the page takes in', () => {
  it('takes photos and short videos, and nothing else', () => {
    expect(isMediaFile(file('a.jpg', 'image/jpeg'))).toBe(true)
    expect(isMediaFile(file('a.mov', 'video/quicktime'))).toBe(true)
    expect(isMediaFile(file('a.pdf', 'application/pdf'))).toBe(false)
    expect(isMediaFile(file('a.mp3', 'audio/mpeg'))).toBe(false)
  })

  it('holds a clip to its own size, not a photo’s', () => {
    expect(maxBytesFor(file('a.jpg', 'image/jpeg'))).toBe(IMAGE_MAX_BYTES)
    expect(maxBytesFor(file('a.mov', 'video/quicktime'))).toBe(VIDEO_MAX_BYTES)
  })
})

describe('a clip that is turned away', () => {
  it('is permanent, so it is never parked to be retried', () => {
    expect(classifySyncError(new PermanentUploadError('A video can be up to 60 seconds.'))).toBe('permanent')
  })
})
