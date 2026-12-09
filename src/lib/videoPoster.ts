// What a video file says about itself, and the still that stands for it.
//
// Read in the webview the clip is being added from, before a byte of it moves:
// its length (so a clip that is too long is refused before it uploads), its
// shape, and one frame to be its poster. The poster is an ordinary photo from
// here on, which is what lets every surface that draws photos draw a video.
//
// Best-effort throughout. A device that cannot decode a codec (HEVC in some
// browsers) gets `null` back, and the clip is kept without a poster: it draws
// as a dark tile with its play mark, and plays wherever it can be decoded.

import { analyzeImage } from './imageCompress'

export interface VideoFacts {
  /** Seconds. */
  duration: number
  /** Display size, already turned the right way up. */
  width: number
  height: number
  /** A JPEG still, or null if no frame could be drawn. */
  poster: Blob | null
  /** The poster's average colour, for the print and the loading wash. */
  color?: string | undefined
}

const POSTER_MAX_EDGE = 1400
const POSTER_QUALITY = 0.8
const LOAD_TIMEOUT_MS = 8000
const SEEK_TIMEOUT_MS = 5000

/** Where the poster is taken: a moment in, past a fade-up from black. */
export function posterTime(duration: number): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0
  return Math.min(1, duration / 4)
}

/** Moments to try for the poster, best first: early, then the middle. */
export function posterTimes(duration: number): number[] {
  const first = posterTime(duration)
  const middle = Number.isFinite(duration) && duration > 0 ? duration / 2 : 0
  return middle > first + 0.25 ? [first, middle] : [first]
}

/** Perceived brightness 0–255 of a `#rrggbb` colour; 0 when there is none. */
export function lumaOf(hex: string | undefined): number {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex ?? '')
  if (!m) return 0
  const [r, g, b] = [m[1]!, m[2]!, m[3]!].map((p) => parseInt(p, 16)) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Is a frame's average colour so dark it would draw as an empty tile? */
export function isNearBlack(hex: string | undefined): boolean {
  return lumaOf(hex) < 16
}

/** The size a frame is drawn at: whole, never enlarged, longest edge capped. */
export function fitWithin(width: number, height: number, maxEdge: number): { w: number; h: number } {
  const longest = Math.max(width, height)
  const scale = longest > maxEdge ? maxEdge / longest : 1
  return { w: Math.max(1, Math.round(width * scale)), h: Math.max(1, Math.round(height * scale)) }
}

function once(target: HTMLVideoElement, event: string, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => done(false), ms)
    const onEvent = () => done(true)
    const onError = () => done(false)
    function done(ok: boolean) {
      clearTimeout(timer)
      target.removeEventListener(event, onEvent)
      target.removeEventListener('error', onError)
      resolve(ok)
    }
    target.addEventListener(event, onEvent, { once: true })
    target.addEventListener('error', onError, { once: true })
  })
}

/** Seek to `at` and draw that frame as a JPEG. Null if the device cannot. */
async function drawFrame(
  video: HTMLVideoElement,
  at: number,
  width: number,
  height: number,
): Promise<Blob | null> {
  try {
    video.currentTime = at
    if (!(await once(video, 'seeked', SEEK_TIMEOUT_MS))) return null
    const { w, h } = fitWithin(width, height, POSTER_MAX_EDGE)
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(video, 0, 0, w, h)
    return await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', POSTER_QUALITY),
    )
  } catch {
    return null
  }
}

/** Read a clip's length and shape and draw its poster. Null when it cannot be read here. */
export async function readVideo(file: Blob): Promise<VideoFacts | null> {
  if (typeof document === 'undefined') return null
  let url: string | null = null
  const video = document.createElement('video')
  try {
    url = URL.createObjectURL(file)
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'
    video.src = url

    if (!(await once(video, 'loadedmetadata', LOAD_TIMEOUT_MS))) return null
    const duration = video.duration
    const width = video.videoWidth
    const height = video.videoHeight
    if (!Number.isFinite(duration) || !width || !height) return null

    // A clip often opens on black (a fade-up, a covered lens). Take the first
    // frame; if it is dark, look once more at the middle and keep the brighter.
    let poster: Blob | null = null
    let color: string | undefined
    for (const at of posterTimes(duration)) {
      const frame = await drawFrame(video, at, width, height)
      if (!frame) continue
      const frameColor = (await analyzeImage(frame)).color
      if (!poster || lumaOf(frameColor) > lumaOf(color)) {
        poster = frame
        color = frameColor
      }
      if (!isNearBlack(frameColor)) break
    }

    return { duration, width, height, poster, color }
  } catch {
    return null
  } finally {
    video.removeAttribute('src')
    video.load()
    if (url) URL.revokeObjectURL(url)
  }
}
