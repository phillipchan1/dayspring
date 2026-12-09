import { formatDuration } from '@/lib/media'
import './videoMark.css'

/**
 * The video mark for React surfaces. The host it sits in must be positioned
 * (give it the `has-video-mark` class). `small` is the disc alone, for prints.
 */
export function VideoMark({
  duration,
  small = false,
}: {
  duration?: number | null | undefined
  small?: boolean
}) {
  const length = formatDuration(duration)
  return (
    <span className={small ? 'video-mark video-mark--small' : 'video-mark'} aria-hidden>
      <span className="video-mark__play">
        <svg viewBox="0 0 24 24" focusable="false">
          <path d="M9 6.8v10.4a.6.6 0 0 0 .9.5l8.4-5.2a.6.6 0 0 0 0-1L9.9 6.3a.6.6 0 0 0-.9.5z" />
        </svg>
      </span>
      {length && !small && <span className="video-mark__time">{length}</span>}
    </span>
  )
}
