// One quiet line for a clip that could not be kept.
//
// A photo that is too big has always just not gone in. A video is more likely
// to be turned away (a minute is not much for a phone), and nothing happening
// after a drop reads as a page that stopped listening. This says why, once,
// in the words `videoRefusal` wrote, and then leaves.

import { PermanentUploadError } from './attachments'

type Listener = (message: string | null) => void

const listeners = new Set<Listener>()

export function sayMediaNotice(message: string | null): void {
  for (const listener of listeners) listener(message)
}

export function subscribeMediaNotice(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** If this is a clip turned away for its length or size, say so. Returns whether it did. */
export function noteUploadRefusal(error: unknown): boolean {
  if (!(error instanceof PermanentUploadError)) return false
  sayMediaNotice(error.message)
  return true
}
