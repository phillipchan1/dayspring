// Settings are localStorage-backed for instant reads, and synced to the cloud
// via profiles.settings so they follow the user across desktop and web.

import type { ThemeId } from './resolveTheme'
import { getVoice, voiceForPalettes, type VoiceId } from './voices'

export type Appearance = 'light' | 'dark' | 'auto'

/** The writing/reading surface face. The picker maps each to a CSS var. */
export type EditorFont = 'serif' | 'literary' | 'typewriter' | 'mono' | 'sans' | 'readable'

/**
 * EditorFont → the CSS custom property fed into `--font-editor`. Points at the
 * family tokens declared in themes.css (`:root`) rather than raw stacks, so the
 * font definitions live in one place.
 */
export const EDITOR_FONT_VARS: Record<EditorFont, string> = {
  // Fixed tokens only — never one a voice repoints. See themes.css `:root`.
  serif: 'var(--face-serif)', // Newsreader (default)
  literary: 'var(--face-literary)', // Fraunces
  typewriter: 'var(--font-iawriter)', // iA Writer Duo
  mono: 'var(--font-mono)', // JetBrains Mono
  sans: 'var(--face-sans)', // Inter
  readable: 'var(--font-atkinson)', // Atkinson Hyperlegible
}

/**
 * Faces added after stable shipped. They are NOT `EditorFont` members, for the
 * same reason `'auto'` is not: `editorFont` is written into the synced
 * `profiles.settings` row that a client on the other release channel reads, and
 * that client does `EDITOR_FACE_METRICS[s.editorFont].scale` — an id it has
 * never heard of is a TypeError in `applyEditorFace`, on every launch.
 *
 * So the choice is carried twice. `editorFont` holds `fallback`, a real id the
 * older client renders sensibly (a serif stays a serif); `editorFontExtra`
 * holds the face itself, which only this client reads. See `resolveWritingFace`.
 *
 * The `scale` / `leading` are measured the way EDITOR_FACE_METRICS is below:
 * √(x-height × cap height), set to the mean of where the six faces above land.
 * Merriweather is the biggest face in the picker per em, hence the smallest
 * scale; its tall x-height also wants a little more air between lines.
 */
export type ExtraEditorFont = 'lora' | 'merriweather' | 'literata' | 'lato'

/** Every face the picker can name; `'auto'` (follow the voice) is a separate flag. */
export type WritingFace = EditorFont | ExtraEditorFont

export const EXTRA_EDITOR_FONTS: Record<
  ExtraEditorFont,
  { var: string; fallback: EditorFont; scale: number; leading: number }
> = {
  lora: { var: 'var(--face-lora)', fallback: 'serif', scale: 0.93, leading: 1 },
  merriweather: { var: 'var(--face-merriweather)', fallback: 'serif', scale: 0.85, leading: 1.04 },
  literata: { var: 'var(--face-literata)', fallback: 'serif', scale: 0.92, leading: 1 },
  lato: { var: 'var(--face-lato)', fallback: 'sans', scale: 0.91, leading: 1 },
}

export function isExtraEditorFont(face: string | null | undefined): face is ExtraEditorFont {
  return !!face && Object.prototype.hasOwnProperty.call(EXTRA_EDITOR_FONTS, face)
}

/** Every face's CSS family token, for anything that needs to render a sample. */
export const WRITING_FACE_VARS: Record<WritingFace, string> = {
  ...EDITOR_FONT_VARS,
  lora: EXTRA_EDITOR_FONTS.lora.var,
  merriweather: EXTRA_EDITOR_FONTS.merriweather.var,
  literata: EXTRA_EDITOR_FONTS.literata.var,
  lato: EXTRA_EDITOR_FONTS.lato.var,
}

/**
 * The face the writing surface is actually set in.
 *
 * `editorFontExtra` is honoured only while `editorFont` still equals its
 * fallback. An older client changing the font writes a different `editorFont`
 * and leaves our key untouched, so a mismatch means someone chose again
 * elsewhere and this key is stale. An id this client doesn't know (a face added
 * later still) falls through to its `editorFont` fallback the same way.
 */
export function resolveWritingFace(
  s: Pick<Settings, 'editorFont' | 'editorFontAuto' | 'editorFontExtra'>,
): WritingFace {
  const extra = s.editorFontExtra
  if (!s.editorFontAuto && isExtraEditorFont(extra) && EXTRA_EDITOR_FONTS[extra].fallback === s.editorFont) {
    return extra
  }
  return s.editorFont
}

/** The settings patch for a picker choice. */
export function writingFacePatch(choice: WritingFace | 'auto'): Partial<Settings> {
  // Auto needs no more: reconcileVoice drops a stale editorFontExtra with it.
  if (choice === 'auto') return { editorFontAuto: true }
  if (isExtraEditorFont(choice)) {
    return {
      editorFontAuto: false,
      editorFont: EXTRA_EDITOR_FONTS[choice].fallback,
      editorFontExtra: choice,
    }
  }
  // null, not undefined: remote apply merges over local state, and a missing key
  // would leave the previous extra face standing on the other device.
  return { editorFontAuto: false, editorFont: choice, editorFontExtra: null }
}

/**
 * How big, and how loosely led, each face has to be set to read at the same
 * size as Newsreader at the reader's own number.
 *
 * A voice tunes its own face (`--font-scale` in themes.css: Plainsong's mono at
 * 0.84, Vellum's Garamond at 1.08). A face picked in Advanced typography used
 * to inherit the VOICE's number, which is the wrong face's: JetBrains Mono at
 * a full 24px in Dawn, Newsreader at 17px in Plainsong.
 *
 * Measured, not guessed. Apparent size is taken as √(x-height × cap height),
 * the lowercase body and the capitals together: a face with a tall x and
 * short capitals (JetBrains Mono, Inter) does not read as big as its x alone
 * says. Every face lands at 86–94% of Newsreader's — the band the serif
 * voices themselves sit in. The first tuning matched x-height against width
 * and set Mono at 0.72, Typewriter at 0.78: 76–79% of Newsreader, and they
 * read visibly small beside every other face. Fixed-pitch faces sit at the
 * low end of the band, because even strokes and wide cells read large.
 */
export const EDITOR_FACE_METRICS: Record<EditorFont, { scale: number; leading: number }> = {
  serif: { scale: 1, leading: 1 },
  literary: { scale: 0.96, leading: 1 },
  typewriter: { scale: 0.88, leading: 1.06 },
  mono: { scale: 0.84, leading: 1.07 },
  sans: { scale: 0.9, leading: 1 },
  readable: { scale: 0.97, leading: 1.02 },
}

/**
 * Point the writing surface at the settings' face.
 *
 * Following the voice: every inline property comes OFF, so the [data-theme]
 * block's face and tuning show through (an inline value would pin every voice
 * to one face). A face picked by hand: the face, plus that face's own scale —
 * unless it is the voice's own face, whose tuning the voice already carries.
 */
export function applyEditorFace(
  root: HTMLElement,
  s: Pick<Settings, 'editorFont' | 'editorFontAuto' | 'editorFontExtra' | 'voice'>,
): void {
  const face = resolveWritingFace(s)
  const own = s.editorFontAuto || face === getVoice(s.voice).face
  if (s.editorFontAuto) root.style.removeProperty('--font-editor')
  else root.style.setProperty('--font-editor', WRITING_FACE_VARS[face])
  if (own) {
    root.style.removeProperty('--font-scale')
    root.style.removeProperty('--line-height-scale')
  } else {
    const m = isExtraEditorFont(face) ? EXTRA_EDITOR_FONTS[face] : EDITOR_FACE_METRICS[face]
    root.style.setProperty('--font-scale', String(m.scale))
    root.style.setProperty('--line-height-scale', String(m.leading))
  }
}

export const FONT_SIZE_MIN = 14
export const FONT_SIZE_DEFAULT = 24
export const FONT_SIZE_MAX = 36

const SETTINGS_FORMAT_VERSION = 4

/**
 * The three density steps Pages shipped with. Kept only so a saved value can be
 * migrated to `pagesZoom`; nothing reads it any more.
 */
type LegacyPagesDensity = 'wall' | 'shelf' | 'open'

/** Where the legacy steps land on the continuous scale. */
const LEGACY_DENSITY_ZOOM: Record<LegacyPagesDensity, number> = {
  wall: 0.1,
  shelf: 0.45,
  open: 0.85,
}

export type EntriesGroupBy = 'flat' | 'month' | 'year'

export interface Settings {
  // Writing behaviour
  /**
   * Keep the active line vertically centred. The master switch, and still a
   * plain boolean: stable reads this key out of the same synced row, and a
   * string there would read as truthy for "off". Where it applies is
   * `typewriterAlways`; `typewriterMode` folds the two into one choice.
   */
  typewriter: boolean
  /**
   * With `typewriter` on: centre in the normal editor too, not only inside
   * focus mode. A later key — an older client that has never heard of it still
   * reads `typewriter` correctly, and round-trips this one untouched.
   */
  typewriterAlways: boolean
  dimming: boolean // fade non-active paragraphs (focus mode)
  /** Desktop: fade the rail and top bar once you start writing (see useSettle). */
  settleWhileWriting: boolean

  // Editor typography (drive CSS custom props; sliders land in a later checkpoint)
  fontSize: number // px
  lineHeight: number
  maxWidth: number // rem — width of the writing column

  appearance: Appearance
  /** Palette used in light mode (and in auto when the system is light). */
  lightTheme: ThemeId
  /** Palette used in dark mode (and in auto when the system is dark). */
  darkTheme: ThemeId
  editorFont: EditorFont // the writing/reading face

  /**
   * The voice: a palette pair, a type pairing, a scale and an ornament under one
   * name. See lib/voices.ts and D-028.
   *
   * `lightTheme` / `darkTheme` / `editorFont` are NOT replaced by this and are
   * still written on every save, kept in step with the voice. Settings sync is a
   * whole-object last-writer-wins push to one `profiles.settings` row that alpha
   * and stable both use, so a client that has never heard of `voice` still has
   * to find a real palette and a real font id in the blob. Removing them would
   * mean a beta user's theme resets because a voice was picked on another
   * machine — the same shape as the late-Stripe-webhook clobber.
   */
  voice: VoiceId

  /**
   * The palette picked within the voice, by day and by night — only for a voice
   * that offers a choice (Plainsong; see voices.ts `palettes`). Absent / null,
   * or one the current voice doesn't offer: the voice's own palette.
   *
   * Never projected to `lightTheme` / `darkTheme`: those keep the voice's own
   * palettes so a client that predates these ids still renders the voice
   * instead of resetting to Dawn. Optional so an older blob still parses; such
   * a client round-trips the keys untouched.
   */
  paletteLight?: ThemeId | null
  paletteDark?: ThemeId | null

  /**
   * Whether `editorFont` follows the voice (true) or was deliberately chosen
   * (false).
   *
   * This is a separate flag rather than an `'auto'` member of EditorFont for the
   * same cross-channel reason: `EDITOR_FONT_VARS['auto']` would be `undefined`
   * on a client that predates it, and `--font-editor` would resolve to nothing.
   * An older client ignores this key and reads the resolved face instead.
   */
  editorFontAuto: boolean

  /**
   * A hand-picked face that postdates stable (`ExtraEditorFont`), alongside an
   * `editorFont` holding its fallback. Absent / null: the face is `editorFont`.
   * Optional so a blob from a client that has never heard of it still parses;
   * such a client round-trips the key untouched. See `resolveWritingFace`.
   */
  editorFontExtra?: ExtraEditorFont | null

  /**
   * Marks a blob written by a client where `editorFont` names a FACE ('serif'
   * is Newsreader in every voice). Absent: an older writer, where 'serif'
   * resolved through `--font-serif`, which every voice repoints to its own
   * face — so an explicit 'serif' there behaved exactly like following the
   * voice. See `normalizeLegacyFace`.
   */
  faceNamed?: boolean

  /** Entries sidebar: flat list vs month/year section headers. */
  entriesGroupBy: EntriesGroupBy

  /** Sidebar: show a one-line body excerpt below each entry title. */
  showEntryPreview: boolean

  /**
   * Pages: how close you're standing to the wall, 0 (far) → 1 (near).
   *
   * Continuous, not three steps. See features/pages/zoom.ts — the interpolator
   * there is the only thing that turns this into geometry.
   */
  pagesZoom: number

  /** Desktop rail: show text labels beside icons. */
  railLabels: boolean

  /** Style the first line as the entry title (editor + rendered/exported markdown). */
  firstLineTitle: boolean

  /** Set the entry's date above its title, in the voice's label face. */
  dateline: boolean

  /** Draw the voice's own caret (desktop). Off: the system caret. */
  voiceCaret: boolean

  /**
   * Show markdown's raw syntax characters (`*`, `**`, `#`, `==`) in the editor.
   * Off — the default — hides them until the cursor is inside the span, so the
   * page reads as formatted prose. The characters are always in the document
   * either way; this only changes what's painted.
   */
  showMarkdownSyntax: boolean

  /** Desktop only: enable developer tools shortcut (⌘⌥I). */
  devMode: boolean

  /** Skip a ritual's preview/threshold and begin writing on selection. */
  skipRitualPreview: boolean

  /**
   * Reading a page: show a sliver of the pages either side of it.
   *
   * On, they slide in beside the page and say "there is more this way" without
   * being readable. Off is a single page on a bare ground — which is the point
   * of opening one. The chevrons, ← / →, and the swipe all work either way, so
   * turning this off costs no navigation, only the preview.
   */
  readerLeaves: boolean

  /**
   * Scripture reading: show the ESV's section headings ("Jesus Calms a Storm")
   * above their paragraphs. They are Crossway's editorial labels, not the
   * text, so they can be turned off; psalm titles and the like always show.
   */
  scriptureHeadings: boolean

  /**
   * Whether the journal may propose markings — shown as **heartIQ**. Display
   * name only; this field, the API route, and every call site keep `noticing`.
   *
   * **Nothing reads this today, and that is deliberate.** heartIQ used to run
   * while you wrote, proposing lines into a margin down the right of the page.
   * That margin is gone and so is the proposing: being shown what a machine
   * made of your half-finished sentence is an interruption whether or not it
   * costs a millisecond. The engine is intact and waiting on a reading surface
   * to live in — this switch comes back to Settings when there is something for
   * it to switch. See D-026.
   */
  noticing: boolean

  /** Share anonymous feature-usage counts — never entry content. See lib/analytics.ts. */
  shareUsage: boolean

  /**
   * Remember the place and weather when a page is started today.
   *
   * The device is asked once. After that the snap is silent. Off is off —
   * timezone is still stored (no permission), place and weather are not.
   */
  rememberWhereYouWrite: boolean

  /**
   * The newest release whose First Light deck this account has seen.
   *
   * Optional on purpose: `undefined` means "never seen one", which is every
   * existing user on the day First Light ships — exactly the people who need to
   * be told the entries list moved. Onboarding stamps CURRENT_RELEASE_ID so a
   * brand-new account is never told what changed about an app it has not used.
   *
   * Safe to live in `settings` even though sync is last-writer-wins: the worst
   * a stale blob can do is show one deck a second time on one device, and
   * FirstLight keeps a localStorage guard against even that. Contrast the app
   * lock verifier, which needed its own column because losing a write there
   * switches the lock off.
   */
  lastSeenRelease?: string
  /**
   * VOLUMES (alpha) — the last page of every volume that has closed, oldest
   * first. A volume closes when about a notebook's worth has been written
   * (`src/features/volumes/volumes.ts`); once closed, its boundary is kept
   * here so editing an old page can never reopen a volume that already went
   * on the shelf. Losing a write is harmless: the boundaries are recomputed
   * the same way from the same pages.
   */
  volumeClosings?: string[]
  /** Names the writer gave volumes, keyed by the volume's FIRST page id. Never app-given. */
  volumeNames?: Record<string, string>
  /** How many closed volumes the writer has been shown closing. Undefined = never counted. */
  volumeSeen?: number
  /**
   * Names the writer gave a month or a season on the Ascent — "month:2026-06",
   * "season:fall-2026". The app only ever names by the calendar; these are the
   * writer's, shown beside the calendar name, never instead of it.
   */
  periodNames?: Record<string, string>
  /** How volumes look on the shelf: covers facing out (default), flat notebooks, or classic spines. */
  volumeStyle?: 'covers' | 'flat' | 'classic'
}

const DEFAULTS: Settings = {
  typewriter: true,
  typewriterAlways: false,
  dimming: true,
  settleWhileWriting: true,
  fontSize: 24,
  lineHeight: 1.7,
  maxWidth: 42,
  appearance: 'auto',
  lightTheme: 'dawn',
  darkTheme: 'ink',
  editorFont: 'serif',
  voice: 'dawn',
  editorFontAuto: true,
  faceNamed: true,
  entriesGroupBy: 'flat',
  showEntryPreview: false,
  pagesZoom: 0.6,
  railLabels: false,
  firstLineTitle: true,
  dateline: true,
  voiceCaret: true,
  showMarkdownSyntax: false,
  devMode: false,
  skipRitualPreview: false,
  readerLeaves: true,
  scriptureHeadings: true,
  noticing: false,
  shareUsage: true,
  rememberWhereYouWrite: true,
}

/**
 * The defaults a fresh install gets, exported under a name that reads clearly
 * at a call site.
 *
 * Note this is NOT the same as `migrateSettings({})` — a blob with no `v` is
 * treated as version 1, so the v3 font bump applies and fontSize comes back
 * 28 rather than 24. Anything that wants "what a new user sees" wants this.
 */
export const DEFAULT_SETTINGS: Settings = DEFAULTS

const STORAGE_KEY = 'dayspring.settings.v1'

type StoredSettings = Partial<Settings> & {
  theme?: string
  followSystem?: boolean
  pagesDensity?: LegacyPagesDensity
  v?: number
}

/**
 * Carry an older writer's explicit 'serif' across the change in what it means.
 *
 * Before the writing faces were fixed tokens (themes.css `--face-*`), the
 * picker's "Serif" pointed at `--font-serif`, which every voice repoints to
 * its OWN face: an explicit Serif followed the voice in all six of them,
 * mono in Plainsong included. Read literally now, that same stored value set
 * Newsreader under a Plainsong title — a body face the writer never saw
 * before and never chose. So a blob that predates named faces and says
 * "serif, not auto" is read as what it always rendered: follow the voice.
 *
 * Runs on local load AND on every remote apply — stable still writes the old
 * shape into the shared `profiles.settings` row. Only 'serif' is carried:
 * 'literary' and 'sans' rendered something other than the voice's face before
 * too, and keep their (now honest) meaning.
 */
export function normalizeLegacyFace<T extends Partial<Settings>>(blob: T): T {
  if (blob.faceNamed) return blob
  if (blob.editorFontAuto === false && blob.editorFont === 'serif') {
    return { ...blob, editorFontAuto: true, faceNamed: true }
  }
  return blob.editorFontAuto === undefined && blob.editorFont === undefined
    ? blob
    : { ...blob, faceNamed: true }
}

/**
 * Bring a stored blob up to the current format.
 *
 * Pure and exported so the migrations can be tested without a DOM — each one is
 * a one-way door that runs against real users' saved preferences, and getting
 * one wrong silently changes something they chose deliberately.
 */
export function migrateSettings(stored: StoredSettings): Settings {
  const parsed = normalizeLegacyFace(stored)
  const merged = { ...DEFAULTS, ...parsed, faceNamed: true }
  const legacyAppearance = parsed.appearance === undefined
  // Legacy theme + followSystem → appearance.
  if (legacyAppearance) {
    if (parsed.followSystem) merged.appearance = 'auto'
    else if (parsed.theme === 'dawn') merged.appearance = 'light'
    else merged.appearance = 'dark'
    // Font slider was 13–22; nudge saved sizes once when upgrading.
    if (typeof parsed.fontSize === 'number') {
      merged.fontSize = Math.max(FONT_SIZE_MIN, Math.min(FONT_SIZE_MAX, parsed.fontSize + 3))
    }
  }
  // Each migration is gated on the version that introduced it, NOT on
  // "older than current" — a v3 reader re-running the v3 font bump would add
  // another 4px to a size the user had already been given once.
  const version = parsed.v ?? 1
  if (version < 3) {
    merged.fontSize = Math.max(
      FONT_SIZE_MIN,
      Math.min(FONT_SIZE_MAX, (merged.fontSize ?? DEFAULTS.fontSize) + 4),
    )
  }
  if (version < 4) {
    // Three density steps became one continuous zoom.
    const legacy = (parsed as { pagesDensity?: LegacyPagesDensity }).pagesDensity
    if (legacy && legacy in LEGACY_DENSITY_ZOOM) {
      merged.pagesZoom = LEGACY_DENSITY_ZOOM[legacy]
    }
  }
  // The voice arrives WITHOUT a format bump, gated on its own absence rather
  // than on a version number. That is deliberate: stable is still reading v4,
  // a shipped client cannot be made tolerant after the fact, and bumping would
  // hand it a blob it has to guess at. Nothing here writes a value an older
  // reader cannot use — every slot still ends up holding a real ThemeId and a
  // real EditorFont id. The format bump, and the removal of these projections,
  // lands one release after stable can read the new shape.
  if (parsed.voice === undefined) {
    merged.voice = voiceForPalettes(parsed.lightTheme, parsed.darkTheme)
    // Someone who never opened the font picker follows the voice. Someone who
    // deliberately chose iA Writer chose it, and keeps it.
    merged.editorFontAuto = parsed.editorFont === undefined || parsed.editorFont === 'serif'
  }
  merged.pagesZoom = Math.max(0, Math.min(1, merged.pagesZoom ?? DEFAULTS.pagesZoom))
  merged.fontSize = Math.max(FONT_SIZE_MIN, Math.min(FONT_SIZE_MAX, merged.fontSize))
  return reconcileVoice(merged)
}

/**
 * Keep the projected keys in step with the voice.
 *
 * `voice` is the source of truth. `lightTheme`, `darkTheme` and — while
 * `editorFontAuto` is on — `editorFont` are projections of it that exist purely
 * so a client on the other release channel finds something valid in the shared
 * `profiles.settings` row. Run on every read and every write, so the two can
 * never drift apart and leave an older reader holding a palette its user never
 * chose.
 *
 * A night-only voice has no light palette to project, so that slot is left
 * untouched rather than being filled with something arbitrary.
 */
export function reconcileVoice(next: Settings): Settings {
  const voice = getVoice(next.voice)
  return {
    ...next,
    lightTheme: voice.light ?? next.lightTheme,
    darkTheme: voice.dark,
    editorFont: next.editorFontAuto ? voice.face : next.editorFont,
    // Following the voice again retires a hand-picked extra face.
    ...(next.editorFontAuto && next.editorFontExtra ? { editorFontExtra: null } : {}),
  }
}

function load(): Settings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULTS
    const parsed = JSON.parse(raw) as StoredSettings
    const migrated = migrateSettings(parsed)
    // Also written back when the blob predates named faces, so the corrected
    // face (normalizeLegacyFace) is what gets stored and synced, not just what
    // renders.
    if ((parsed.v ?? 1) < SETTINGS_FORMAT_VERSION || !parsed.faceNamed) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...migrated, v: SETTINGS_FORMAT_VERSION }))
      } catch {
        /* ignore quota / private-mode failures */
      }
    }
    return migrated
  } catch {
    return DEFAULTS
  }
}

let state: Settings = load()
const listeners = new Set<() => void>()

function emit() {
  for (const l of listeners) l()
}

export const settingsStore = {
  get(): Settings {
    return state
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
  update(patch: Partial<Settings>): void {
    state = reconcileVoice({ ...state, ...patch })
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, v: SETTINGS_FORMAT_VERSION }))
    } catch {
      // ignore quota / private-mode failures
    }
    emit()
  },
  reset(): void {
    settingsStore.update(DEFAULTS)
  },
  /**
   * Apply settings fetched from the cloud. Remote wins over whatever is in
   * localStorage, so intentional choices made on another device take effect
   * immediately.
   *
   * Note this DOES notify subscribers (it has to — the UI must repaint), so it
   * is not in itself a defence against an echo write-back. useSettingsSync
   * suppresses that by remembering what it last pushed.
   */
  applyRemote(remote: Partial<Settings>): void {
    state = reconcileVoice({ ...state, ...normalizeLegacyFace(remote), faceNamed: true })
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, v: SETTINGS_FORMAT_VERSION }))
    } catch {
      // ignore quota / private-mode failures
    }
    emit()
  },
}
