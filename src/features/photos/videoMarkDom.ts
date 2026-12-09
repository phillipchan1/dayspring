import { formatDuration } from '@/lib/media'
import './videoMark.css'

const PLAY_PATH =
  'M9 6.8v10.4a.6.6 0 0 0 .9.5l8.4-5.2a.6.6 0 0 0 0-1L9.9 6.3a.6.6 0 0 0-.9.5z'

/**
 * Lay the video mark over `host` (the box a poster is drawn in). Idempotent: a
 * host that already wears one keeps it, since a redraw must not stack them.
 * Used by the DOM surfaces (editor widgets, the reader); `VideoMark.tsx` is the
 * same mark for React ones.
 */
export function addVideoMark(
  host: HTMLElement,
  duration?: number | null,
  size: 'normal' | 'small' = 'normal',
): HTMLElement {
  const existing = host.querySelector<HTMLElement>(':scope > .video-mark')
  if (existing) return existing
  const doc = host.ownerDocument
  host.classList.add('has-video-mark')

  const mark = doc.createElement('span')
  mark.className = size === 'small' ? 'video-mark video-mark--small' : 'video-mark'
  mark.setAttribute('aria-hidden', 'true')

  const play = doc.createElement('span')
  play.className = 'video-mark__play'
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('focusable', 'false')
  const path = doc.createElementNS('http://www.w3.org/2000/svg', 'path')
  path.setAttribute('d', PLAY_PATH)
  svg.append(path)
  play.append(svg)
  mark.append(play)

  const length = formatDuration(duration)
  if (length) {
    const time = doc.createElement('span')
    time.className = 'video-mark__time'
    time.textContent = length
    mark.append(time)
  }

  host.append(mark)
  return mark
}
