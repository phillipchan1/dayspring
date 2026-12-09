// Photos and short videos: what Dayspring keeps, and how much of it.
//
// A video is kept the way a photo is: a content-addressed object in the owner's
// prefix, named in the entry by the same `![caption](attachment:<hash>.<ext>)`
// line. The extension is what says it moves. Nothing else about the text
// changes, so a page that holds a video is still plain markdown, sets and
// captions work as they did, and an app that predates videos draws the line as
// a photo it cannot load rather than losing it.
//
// What a video adds is stored beside it, in `attachments.metadata`: how long it
// runs, and the poster, which is an ordinary photo of its own. Every surface
// that draws a photo draws a video's poster, so the wall, the cards, the
// Ledger and the volumes needed no second code path (D-037).

const MB = 1024 * 1024

/**
 * A short video, not a film. The Worker buffers an upload in memory to check its
 * fingerprint, which is why the byte limit sits under its 50 MB ceiling; a
 * minute is what a phone's 1080p clip comes to inside it.
 */
export const VIDEO_MAX_BYTES = 40 * MB
export const VIDEO_MAX_SECONDS = 60

export const VIDEO_EXTS = ['mp4', 'm4v', 'mov', 'webm'] as const

const VIDEO_MIME_BY_EXT: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/x-m4v',
  mov: 'video/quicktime',
  webm: 'video/webm',
}

const EXT_BY_VIDEO_MIME: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/x-m4v': 'm4v',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
}

/** Is a stored attachment's extension one of a video's? */
export function isVideoExt(ext: string | null | undefined): boolean {
  return !!ext && ext.toLowerCase() in VIDEO_MIME_BY_EXT
}

/** The MIME type a stored video is served as, from its extension. */
export function videoMimeForExt(ext: string): string | undefined {
  return VIDEO_MIME_BY_EXT[ext.toLowerCase()]
}

type Named = { type?: string; name?: string }

/** Is this file a video the picker, the pasteboard or a drop handed over? */
export function isVideoFile(file: Named): boolean {
  const type = (file.type ?? '').toLowerCase()
  if (type.startsWith('video/')) return true
  // iOS drags and some pasteboards name the type by UTI.
  if (/^public\.(mpeg-4|movie)$|^com\.apple\.quicktime-movie$/.test(type)) return true
  return /\.(mp4|m4v|mov|webm)$/i.test(file.name ?? '')
}

/**
 * The extension a video is stored under. A name's own extension wins when it is
 * one we serve; otherwise the type decides; otherwise it is an mp4, which every
 * webview the app runs in can play.
 */
export function videoExtFor(file: Named): string {
  const name = file.name ?? ''
  const dot = name.lastIndexOf('.')
  if (dot >= 0) {
    const ext = name.slice(dot + 1).toLowerCase()
    if (isVideoExt(ext)) return ext
  }
  return EXT_BY_VIDEO_MIME[(file.type ?? '').toLowerCase()] ?? 'mp4'
}

/** `0:07`, `1:00`: the length of a clip, the way a player writes it. */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return ''
  const whole = Math.max(1, Math.round(seconds))
  const m = Math.floor(whole / 60)
  const s = whole % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

/**
 * Why a clip cannot be kept, in words for the person who chose it, or null when
 * it can. `seconds` is unknown when the device cannot read the file's header;
 * then only the size can be judged.
 */
export function videoRefusal(clip: { bytes: number; seconds?: number | undefined }): string | null {
  if (clip.seconds != null && clip.seconds > VIDEO_MAX_SECONDS + 0.5) {
    return `A video can be up to ${VIDEO_MAX_SECONDS} seconds. This one runs ${formatDuration(clip.seconds)}.`
  }
  if (clip.bytes > VIDEO_MAX_BYTES) {
    return `That video is too large to keep. The limit is ${Math.round(VIDEO_MAX_BYTES / MB)} MB.`
  }
  return null
}

/** The line under photos in a set when it holds a video as well. */
export function mediaNoun(counts: { photos: number; videos: number }): string {
  const { photos, videos } = counts
  const part = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`)
  if (videos === 0) return part(photos, 'photo', 'photos')
  if (photos === 0) return part(videos, 'video', 'videos')
  return `${part(photos, 'photo', 'photos')} and ${part(videos, 'video', 'videos')}`
}
