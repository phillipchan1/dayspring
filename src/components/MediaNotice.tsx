import { useEffect, useState } from 'react'
import { subscribeMediaNotice } from '@/lib/mediaNotice'
import { usePresence } from '@/hooks/usePresence'
import './MediaNotice.css'

/** Long enough to read a sentence, short enough not to need dismissing. */
const SHOWN_MS = 6000

/**
 * The line that says why a video was not kept. Mounted beside the update toast,
 * above every surface, since a clip can be dropped onto any editor.
 */
export function MediaNotice() {
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => subscribeMediaNotice(setMessage), [])
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => setMessage(null), SHOWN_MS)
    return () => clearTimeout(timer)
  }, [message])

  const presence = usePresence(message)
  if (!presence.mounted || !presence.value) return null

  return (
    <div
      ref={presence.ref}
      className="media-notice"
      role="status"
      aria-live="polite"
      data-state={presence.state}
    >
      {presence.value}
    </div>
  )
}
