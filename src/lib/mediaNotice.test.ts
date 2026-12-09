import { afterEach, describe, expect, it, vi } from 'vitest'
import { PermanentUploadError } from './attachments'
import { noteUploadRefusal, sayMediaNotice, subscribeMediaNotice } from './mediaNotice'

afterEach(() => vi.restoreAllMocks())

describe('the line that says why a clip was not kept', () => {
  it('says a refusal in its own words, and only a refusal', () => {
    const heard = vi.fn()
    const off = subscribeMediaNotice(heard)
    expect(noteUploadRefusal(new PermanentUploadError('A video can be up to 60 seconds.'))).toBe(true)
    expect(heard).toHaveBeenCalledWith('A video can be up to 60 seconds.')

    heard.mockClear()
    expect(noteUploadRefusal(new Error('Storage upload failed: 500'))).toBe(false)
    expect(heard).not.toHaveBeenCalled()
    off()
  })

  it('stops speaking to a listener that left', () => {
    const heard = vi.fn()
    subscribeMediaNotice(heard)()
    sayMediaNotice('anything')
    expect(heard).not.toHaveBeenCalled()
  })
})
