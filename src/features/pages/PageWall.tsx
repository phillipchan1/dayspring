import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useVirtualRange } from '@/hooks/useVirtualRange'
import { useEntryMultiSelect } from '@/features/journal/useEntryMultiSelect'
import {
  EntryContextMenu,
  type EntryMenuAction,
  type EntryMenuPhase,
} from '@/features/journal/EntryContextMenu'
import {
  EntryBulkMenu,
  type EntryBulkAction,
  type EntryBulkMenuPhase,
} from '@/features/journal/EntryBulkMenu'
import { EntrySelectionBar } from '@/features/journal/EntrySelectionBar'
import { useSuppressNativeContextMenu } from '@/features/journal/useSuppressNativeContextMenu'
import {
  copyEntriesMarkdown,
  copyEntriesText,
  exportEntriesZip,
} from '@/features/journal/entryBulkActions'
import { nextEntryIdAfterDelete } from '@/features/journal/entryFocusAfterDelete'
import type { Entry } from '@/lib/types'
import { BlankPageCard, BlankPageRow } from './BlankPage'
import { PageCard } from './PageCard'
import { PageRow } from './PageRow'
import { track } from '@/lib/analytics'
import { FACET_PHOTO, type FacetIndex } from './facets'
import { pagePhotos, type PagePhoto } from './pagePhotos'
import { PhotoPeek, type PeekAnchor } from './PhotoPeek'
import { useRowSwipe } from './useRowSwipe'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { MARK_KINDS } from '@/lib/markKinds'
import type { SpiritualItemType } from '@/lib/types'
import {
  buildWallItems,
  calendarAtRow,
  collapseUnlit,
  isCurrentCalendarWeek,
  monthMarks,
  seamLabel,
  selectionOrder,
  withBlankPage,
  yearRows,
  type WallItem,
} from './wallItems'
import { pageExcerpt, type PageExcerpt } from './pageExcerpt'
import { useWallMarquee } from './useWallMarquee'
import { cardHeightFor, cardLinesFor, clampZoom, isRows, specBeside,
  specForZoom, wheelZoomDelta } from './zoom'
import {
  buildWallRows,
  chooseGrain,
  firstItemIndexAtRow,
  itemIndexByRowOffset,
  visibleItemCount,
  type WallLayoutRow,
} from './wallRows'

/**
 * How tall the wall is to the eye.
 *
 * `clientHeight` also counts the strip the scroller keeps above the first row so
 * a hovered card's lift and glow are not clipped (`--pg-wall-inset`, Pages.css).
 * That strip is pulled out of the layout by an equal negative margin, so every
 * row ↔ `scrollTop` conversion here stays exact — but a measurement of the box
 * has to take it back off, or a page of rows is counted a fraction too tall and
 * the last card scrolls into view a few pixels short.
 */
function wallViewportHeight(el: HTMLElement): number {
  return el.clientHeight - (Number.parseFloat(getComputedStyle(el).paddingTop) || 0)
}

type VisibleCell =
  | {
      kind: 'item'
      item: WallItem
      itemIndex: number
      fold?: { item: WallItem; itemIndex: number }
    }
  | { kind: 'section'; row: Extract<WallLayoutRow, { kind: 'section' }> }

export interface WallJumpTarget {
  year: number
  /** 0-11. */
  month: number
  /** The first matching page in that month, before wall folding. */
  entryId: string
  /** Makes clicking the same cell twice a fresh request. */
  request: number
  /**
   * Land ON this page rather than at the top of its month: at once, a third of
   * the way down so the days either side show, with the "you were here" edge.
   * For arriving from a page (see `around` in PagesView), where the wall has
   * just been rearranged under you and a smooth scroll would cross years.
   */
  here?: boolean
}

interface Props {
  /** Wall order — newest first. */
  entries: Entry[]
  /** How close you're standing, 0 (far) → 1 (near). */
  zoom: number
  onZoom: (next: number) => void
  /**
   * A phone-width viewport.
   *
   * The zoom bands are widths in pixels, so the ramp has to be re-measured for
   * the width there actually is — and a row has to be a tap target rather than
   * a pointer's row. See `specForZoom`.
   */
  narrow: boolean
  /** Quotes the writer marked, by entry id. */
  markQuotes: Map<string, string[]>
  /** Null when nothing is lit; otherwise the ids that carry every chosen filter. */
  lit: Set<string> | null
  /** Matcher for the lit words themselves. Null when nothing is lit. */
  match: RegExp | null
  /** What each page carries. The rows band draws its margin from this. */
  facetIndex: FacetIndex
  activeId: string | null
  /** Interleave pages from earlier years. */
  echoes: boolean
  /** Click — read the page in the Spread. */
  onOpen: (entryId: string) => void
  /**
   * The page just closed in the Spread, if any.
   *
   * It claims the shared transition name for one beat so the reader shrinks
   * back into the card it grew out of rather than cutting away from it.
   */
  returningId: string | null
  /**
   * A page is open over the wall. The wall stays mounted underneath (so it
   * keeps its place) but nobody can see it, so nothing on it should announce
   * itself until the page closes.
   */
  covered?: boolean | undefined
  /** The open page is beside the wall rather than over it (iPhone Duo). */
  beside?: boolean | undefined
  /** A density-band month the reader asked to see on the wall. */
  jumpTarget?: WallJumpTarget | null
  /** Double-click, or "Open to write" — leave for the editor. */
  onEdit: (entryId: string) => void
  /**
   * The unwritten next page. Optional: listing shots and the pages preview
   * mount this wall with no editor to go to.
   */
  onNew?: (() => void) | undefined
  /**
   * Offer the blank next page at the front of the wall.
   *
   * Only when the wall is the archive itself — not a subject, not a stretch,
   * not a question. A new page is not an answer to "pages that say Naomi".
   */
  offerBlank?: boolean | undefined
  onMenuAction: (action: EntryMenuAction, entry: Entry) => void
  onDeleteEntries: (ids: string[], focusAfterId?: string | null) => void
  /**
   * VOLUMES (alpha): where each volume begins in wall order — its NEWEST page,
   * which is where you meet it scrolling down — mapped to its label. Drawn as
   * a rule in the gutter like the month marks, so it costs no row.
   */
  volumeMarks?: Map<string, string>
  onVolumeMark?: (entryId: string) => void
  /**
   * How many pages the viewport currently holds.
   *
   * Reported up rather than derived beside the slider, because the honest
   * number needs the measured column count and the real scroller height, and
   * both live here. It is what the slider's label says — a count rather than a
   * name for a stop the control does not have.
   */
  onDensity?: (perScreen: number) => void
}

/**
 * A run the filter passed over, folded onto the page that follows it.
 *
 * In the row's lane rather than in the flow, and that is the whole point: a
 * sparse filter puts a gap before nearly every answer, so a seam that took a
 * row — or even a cell — of its own would spend half the wall saying "nothing
 * here" over and over. Drawn here it costs neither, and the answers pack the
 * grid as if the rest of the archive weren't between them.
 *
 * A sibling of the row, not a child, because a row is itself a `<button>`.
 * It keeps the seam's own wall key and item index, so ← and → still step onto
 * it and Enter still opens it: the seam's keyboard contract is unchanged, only
 * where it is drawn.
 */
function WallFold({
  item,
  focused,
  onFocus,
  onKeyDown,
  onExpand,
}: {
  item: WallItem
  focused: boolean
  onFocus: (wallKey: string) => void
  onKeyDown: (wallKey: string, e: React.KeyboardEvent) => void
  onExpand: (wallKey: string) => void
}) {
  const seam = item.seam
  if (!seam) return null
  const label = seamLabel(seam.count, seam.fromIso, seam.toIso)
  return (
    <button
      type="button"
      className="pg__fold"
      data-wall-key={item.key}
      tabIndex={focused ? 0 : -1}
      // The count alone is the visible mark; the span is what makes it an
      // answerable question, so it goes where a reader can actually get it.
      aria-label={`Show ${label}`}
      title={`Show ${label}`}
      onFocus={() => onFocus(item.key)}
      onKeyDown={(e) => onKeyDown(item.key, e)}
      onClick={() => onExpand(item.key)}
    >
      <svg viewBox="0 0 8 5" width="7" height="5" fill="none" aria-hidden>
        <path d="M1 1l3 3 3-3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      </svg>
      <span className="pg__fold-n">{seam.count}</span>
    </button>
  )
}

const EMPTY_SELECTED: Entry[] = []
/** Stable identity, so a page with no markings never re-renders its row. */
const EMPTY_KINDS: SpiritualItemType[] = []
/** Rows need lanes; cards need equal gutters in both directions. */
const ROW_COLUMN_GAP = 28

/**
 * The wall.
 *
 * A uniform grid on purpose. Year markers are a sticky overlay rather than rows
 * in the flow, which keeps every row the same height — that's what lets a
 * 3,500-page archive window cleanly, and it means the year label behaves like a
 * thumb held in a book rather than a header you scroll past and lose.
 *
 * This is also where the entries list's capabilities live now — selecting,
 * renaming, exporting, deleting. Deliberately not a port of its machinery: most
 * of `useEntryListKeyboard` was arbitration between a list and an editor sharing
 * a screen, and they never share one again. What's left is a keydown handler
 * scoped to the grid by ordinary event bubbling.
 */
/**
 * Where the wall was, across the times it isn't mounted.
 *
 * Writing takes Pages off the canvas entirely, so the scroller that knew where
 * you were is thrown away on the way into the editor. Coming back used to mean
 * a fresh scroller at the top, then a jump computed from geometry that hadn't
 * been measured yet — you went in from the top of the wall and came out near
 * the bottom of it.
 *
 * Kept as the PAGE at the top of the viewport plus how far into its row you
 * were (as a fraction of the row), not as a pixel offset: a pixel is only a place for one zoom, one
 * window width and one filter. A page is a place in all of them. Module scope,
 * so it lasts exactly as long as the session and a relaunch starts at now.
 */
let wallPlace: { key: string; into: number } | null = null
/** `photo_peeked` is a yes/no per session, not a hover counter. */
let peekedThisSession = false

export function PageWall({
  entries,
  zoom,
  onZoom,
  narrow,
  markQuotes,
  lit,
  match,
  facetIndex,
  activeId,
  echoes,
  onOpen,
  returningId,
  covered = false,
  beside = false,
  jumpTarget,
  onEdit,
  onNew,
  offerBlank = false,
  onMenuAction,
  onDeleteEntries,
  volumeMarks,
  onVolumeMark,
  onDensity,
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const gridRef = useRef<HTMLDivElement>(null)
  // Memoized: it's a dependency of the column-measuring layout effect, and a
  // fresh object every render would tear down and rebuild the ResizeObserver on
  // every scroll frame.
  const spec = useMemo(
    () => (beside ? specBeside(zoom) : specForZoom(zoom, narrow)),
    [zoom, narrow, beside],
  )
  /** One column's real width, so a card can hold a proportion rather than a height. */
  const [colWidth, setColWidth] = useState(0)
  /**
   * The two renderings, and the only threshold between them.
   *
   * There used to be a third — whole pages, two up, above 0.82 — which is gone
   * with `Leaf`: opening a page is its own view, so the wall does not also need
   * to be a reader (see `zoom.ts`).
   */
  const rows = isRows(zoom, narrow)
  /** Everything that is not a row is a card. */
  const cards = !rows
  const columnGap = rows && !narrow ? ROW_COLUMN_GAP : spec.gap
  const [cols, setCols] = useState(1)
  const [focusIdx, setFocusIdx] = useState(-1)
  const [topYear, setTopYear] = useState<string | null>(null)
  const [topMonth, setTopMonth] = useState<string | null>(null)
  // Seams the reader has opened back up. Cleared whenever the filter changes —
  // an expansion belongs to the question you asked, not to the wall.
  const [expandedSeams, setExpandedSeams] = useState<ReadonlySet<string>>(() => new Set())
  useEffect(() => setExpandedSeams(new Set()), [lit])
  const [phase, setPhase] = useState<EntryMenuPhase>({ kind: 'closed' })
  const [bulkPhase, setBulkPhase] = useState<EntryBulkMenuPhase>({ kind: 'closed' })

  const closeMenu = useCallback(() => setPhase({ kind: 'closed' }), [])
  const closeBulkMenu = useCallback(() => setBulkPhase({ kind: 'closed' }), [])
  const menuTargetId = phase.kind === 'closed' ? null : phase.entry.id

  useSuppressNativeContextMenu(phase.kind !== 'closed' || bulkPhase.kind !== 'closed', () => {
    closeMenu()
    closeBulkMenu()
  })

  // Columns come from the real width, not a breakpoint — the panel is resizable
  // and the window is not the container.
  useLayoutEffect(() => {
    const el = gridRef.current
    if (!el) return
    const measure = () => {
      /*
       * The CONTENT width, not `clientWidth` — which includes the grid's own
       * padding, and this grid carries a good 68px of it. Counting columns
       * against the padded width over-counts them, and deriving a card's
       * portrait height from it made every card a sixth too tall.
       */
      const cs = getComputedStyle(el)
      const w =
        el.clientWidth -
        (Number.parseFloat(cs.paddingLeft) || 0) -
        (Number.parseFloat(cs.paddingRight) || 0)
      if (w <= 0) return
      const fits = Math.floor((w + columnGap) / (spec.minWidth + columnGap))
      const next = Math.max(1, Math.min(spec.maxCols, fits))
      setCols((prev) => (prev === next ? prev : next))
      setColWidth((prev) => {
        const each = Math.floor((w - columnGap * (next - 1)) / next)
        return prev === each ? prev : each
      })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [spec, columnGap])

  // The declared kinds each page carries, in the vocabulary's own order — the
  // row margin's whole content. Built once here rather than per row so a scroll
  // frame never re-derives it.
  const rowMarkings = useMemo(() => {
    const out = new Map<string, SpiritualItemType[]>()
    if (!rows && !cards) return out
    for (const [id, set] of facetIndex.byEntry) {
      const kinds = MARK_KINDS.filter((k) => set.has(k.kind)).map((k) => k.kind)
      if (kinds.length > 0) out.set(id, kinds)
    }
    return out
  }, [rows, cards, facetIndex])

  // Entries arrive newest first, so today's page is the first one — and it is
  // the only thing on a row that is not simply the page itself.
  /*
   * Today's page, and only if there is one.
   *
   * This was simply the newest page, so a journal last opened three weeks ago
   * still wore TODAY on its top row — the one fact on the wall that is about
   * the reader's day rather than the page's.
   */
  const todayId = useMemo(() => {
    const newest = entries[0]
    if (!newest) return null
    const d = new Date(newest.created_at)
    const now = new Date()
    return d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate()
      ? newest.id
      : null
  }, [entries])

  /**
   * What the grid lays out. One cell per page, always.
   *
   * There used to be a second pass over this that fanned a long page out across
   * several cells at reading zoom — the leaf machinery — which is what made
   * `WallItem` carry a `leaf` field and what made the scroller's height an
   * estimate that grew as you scrolled. A page is opened to be read now, so a
   * cell is a page, and the scroller's height is known from the first frame.
   */
  const echoGap = rows
    ? Math.max(
        1,
        Math.floor((narrow ? 700 : 900) / (spec.cardHeight + spec.gap)),
      ) * cols
    : undefined
  const items: WallItem[] = useMemo(
    () =>
      withBlankPage(
        collapseUnlit(
          buildWallItems(entries, echoes, cols, echoGap),
          lit,
          expandedSeams,
        ),
        offerBlank,
      ),
    [entries, echoes, cols, echoGap, lit, expandedSeams, offerBlank],
  )

  /** Echo cards take focus and open, but are never selection targets — see wallItems. */
  const orderIds = useMemo(() => selectionOrder(items), [items])
  const multi = useEntryMultiSelect(orderIds)
  const { selectedIds, clearSelection, selectRangeTo, beginRange, endRange, navigateTo, setAnchor } =
    multi

  const selectedEntries = useMemo(() => {
    if (selectedIds.size === 0) return EMPTY_SELECTED
    return entries.filter((e) => selectedIds.has(e.id))
  }, [entries, selectedIds])
  const selectedRef = useRef(selectedEntries)
  selectedRef.current = selectedEntries

  /**
   * Excerpts are memoized against the entries alone — NOT against the zoom.
   *
   * They are built once at the largest budget any card can want and sliced per
   * card. Keying this on the line budget instead would rebuild 3,500 excerpts on
   * every frame of a pinch, which is the one thing that would make this surface
   * feel slow. Principle 3's latency rule is not only about the editor.
   */
  /**
   * Excerpts, built for the pages actually on screen.
   *
   * This used to build one for every item — all 3,580 of them — and rebuild the
   * lot whenever `items` changed, which is every step of the zoom (columns
   * change, so the item array is new) and every time a subject is lit or
   * cleared (the matcher changes). Forty-two are ever rendered. On a real
   * archive that was well over a second of blocked main thread per interaction,
   * and it is the whole reason moving around felt slow.
   *
   * A memo rather than a ref so the identity changes exactly when the excerpts
   * would: a new matcher or new marks means every excerpt is stale, and a new
   * Map is how that gets said.
   */
  const excerptCache = useMemo(() => new Map<string, PageExcerpt>(), [markQuotes, match])
  const excerptFor = useCallback(
    (entry: Entry): PageExcerpt => {
      const held = excerptCache.get(entry.id)
      if (held) return held
      const made = pageExcerpt(entry, markQuotes.get(entry.id) ?? [], undefined, match)
      excerptCache.set(entry.id, made)
      return made
    },
    [excerptCache, markQuotes, match],
  )

  /**
   * The photos on each page on screen (D-034), read from its markdown and kept
   * until the markdown changes, so a row's `photos` prop is the same array from
   * one scroll frame to the next and its memo holds.
   */
  const photoCache = useMemo(() => new Map<string, { body: string; photos: readonly PagePhoto[] }>(), [])
  const photosFor = useCallback(
    (entry: Entry): readonly PagePhoto[] => {
      const body = entry.body_markdown ?? ''
      const held = photoCache.get(entry.id)
      if (held && held.body === body) return held.photos
      const photos = pagePhotos(body)
      photoCache.set(entry.id, { body, photos })
      return photos
    },
    [photoCache],
  )
  /** Any page in the bracket carries a photo, so the rows keep a lane for prints. */
  const photoLane = rows && (facetIndex.counts.get(FACET_PHOTO) ?? 0) > 0

  /*
   * The prints, one step closer: hover a row with photos and they rise under it.
   *
   * A mouse only. On a phone the long-press is the menu and a tap opens the
   * page, so there is no gesture left that means "show me without opening",
   * and the print alone has to be enough. A short delay, so running the pointer
   * down the list does not strobe photos past the reader.
   */
  const [canPeek, setCanPeek] = useState(false)
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(hover: hover) and (pointer: fine)')
    const update = () => setCanPeek(mq.matches)
    update()
    mq.addEventListener?.('change', update)
    return () => mq.removeEventListener?.('change', update)
  }, [])
  const [peek, setPeek] = useState<{ entryId: string; photos: readonly PagePhoto[]; anchor: PeekAnchor } | null>(null)
  const peekTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const photosForRef = useRef(photosFor)
  photosForRef.current = photosFor
  const entriesRef = useRef(entries)
  entriesRef.current = entries
  const onPeek = useCallback((entryId: string, row: HTMLElement | null) => {
    if (peekTimer.current) clearTimeout(peekTimer.current)
    peekTimer.current = null
    if (!row) {
      setPeek(null)
      return
    }
    peekTimer.current = setTimeout(() => {
      peekTimer.current = null
      if (!row.isConnected) return
      const entry = entriesRef.current.find((e) => e.id === entryId)
      if (!entry) return
      const photos = photosForRef.current(entry)
      if (photos.length === 0) return
      const box = row.getBoundingClientRect()
      const slot = row.querySelector('.pgr__photos')?.getBoundingClientRect()
      setPeek({ entryId, photos, anchor: { top: box.top, bottom: box.bottom, right: slot?.right ?? box.right } })
      if (!peekedThisSession) {
        peekedThisSession = true
        track('photo_peeked')
      }
    }, 160)
  }, [])
  const peekOn = canPeek && rows && !narrow && !covered
  // Anything that moves the row out from under the pointer, or takes the
  // reader's attention elsewhere, puts the photos away.
  useEffect(() => {
    if (!peek) return
    const away = () => onPeek(peek.entryId, null)
    const el = scrollRef.current
    el?.addEventListener('scroll', away, { passive: true })
    window.addEventListener('pointerdown', away, true)
    window.addEventListener('keydown', away, true)
    window.addEventListener('blur', away)
    return () => {
      el?.removeEventListener('scroll', away)
      window.removeEventListener('pointerdown', away, true)
      window.removeEventListener('keydown', away, true)
      window.removeEventListener('blur', away)
    }
  }, [peek, onPeek])
  useEffect(() => {
    if (!peekOn) onPeek('', null)
  }, [peekOn, onPeek])
  useEffect(() => () => {
    if (peekTimer.current) clearTimeout(peekTimer.current)
  }, [])

  const rowLayout = useMemo(
    () => (rows ? buildWallRows(items, cols, undefined, chooseGrain(items)) : null),
    [rows, items, cols],
  )
  /** Whether any cell on the wall carries a fold, so the lane is only paid for when used. */
  const folds = useMemo(
    () => rowLayout?.rows.some((r) => r.kind === 'items' && r.cells.some((c) => c.fold)) ?? false,
    [rowLayout],
  )
  const rowCount = rowLayout?.rows.length ?? Math.ceil(items.length / cols)
  /*
   * A CARD IS A PORTRAIT, not a fixed height.
   *
   * The zoom spec's `cardHeight` is a height in pixels, so a card got taller
   * and shorter relative to its own width as the window resized — at a wide
   * window the far end of the zoom produced letterbox cards, which read as
   * tiles rather than as pages. The prototype pins the shape instead
   * (`aspect-ratio: 3 / 4`), and a page is portrait everywhere in the world.
   *
   * Uniform height is still what the windowing rests on, and it still holds:
   * every card in a given layout is the same size, because they all derive from
   * the same measured column width. Only the rows band keeps its own height,
   * because a row is a row.
   */
  const cardHeight = rows ? spec.cardHeight : cardHeightFor(spec, colWidth)
  const rowHeight = cardHeight + spec.gap
  // What this card actually holds, at the size its prose is actually set in —
  // from the measured height, so a wide display gets the lines its taller cards
  // have room for rather than the nominal budget for some other width.
  const cardLines = cardLinesFor(spec.textRem, cardHeight)
  const virtual = useVirtualRange(scrollRef, rowCount, rowCount > 6, rowHeight)

  /**
   * How many pages fit on screen, reported up for the slider's label.
   *
   * Measured rather than derived from the spec: `maxCols` is a cap and the real
   * column count comes from the container's width, so a spec-derived number
   * would be wrong on every window narrower than the cap allows. Observed on
   * the scroller because the viewport is the other half of the answer.
   */
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el || !onDensity) return
    const report = () => {
      const h = wallViewportHeight(el)
      if (h <= 0 || rowHeight <= 0) return
      const viewportRows = Math.max(1, Math.floor(h / rowHeight))
      const pageCount = rowLayout
        ? visibleItemCount(
            rowLayout,
            Math.floor(el.scrollTop / rowHeight),
            viewportRows,
          )
        : viewportRows * cols
      onDensity(Math.max(1, pageCount))
    }
    report()
    const ro = new ResizeObserver(report)
    ro.observe(el)
    el.addEventListener('scroll', report, { passive: true })
    return () => {
      ro.disconnect()
      el.removeEventListener('scroll', report)
    }
  }, [onDensity, rowHeight, cols, rowLayout])

  const visibleCells = useMemo<VisibleCell[]>(() => {
    if (!rowLayout) {
      const first = virtual.start * cols
      const last = Math.min(items.length, virtual.end * cols)
      return items.slice(first, last).map((item, offset) => ({
        kind: 'item' as const,
        item,
        itemIndex: first + offset,
      }))
    }
    const cells: VisibleCell[] = []
    for (const row of rowLayout.rows.slice(virtual.start, virtual.end)) {
      if (row.kind === 'section') cells.push({ kind: 'section', row })
      else {
        cells.push(
          ...row.cells.map((cell) => ({
            kind: 'item' as const,
            item: cell.item,
            itemIndex: cell.itemIndex,
            ...(cell.fold ? { fold: cell.fold } : {}),
          })),
        )
      }
    }
    return cells
  }, [rowLayout, virtual.start, virtual.end, cols, items])

  // Years present, newest first — the scrubber's stops.
  const years = useMemo(() => {
    const seen: string[] = []
    for (const e of entries) {
      const y = String(new Date(e.created_at).getFullYear())
      if (seen[seen.length - 1] !== y && !seen.includes(y)) seen.push(y)
    }
    return seen
  }, [entries])

  const cardYearRows = useMemo(() => yearRows(items, cols), [items, cols])
  const yearRow = rowLayout?.yearRows ?? cardYearRows

  /**
   * Card-mode month hints. Dense rows use fixed-height in-flow sections; cards
   * retain the lighter overlay because they are a visual wall, not the archive
   * list structure.
   */
  const months = useMemo(
    () => (rowLayout ? [] : monthMarks(items, cols)),
    [rowLayout, items, cols],
  )
  // Volume starts, as rows. Same overlay idea as the months, and a volume
  // mark wins its row — "Volume 23" already says where you are.
  const volumes = useMemo(() => {
    if (!volumeMarks || volumeMarks.size === 0) return []
    const out: { row: number; label: string; id: string }[] = []
    items.forEach((item, i) => {
      if (item.echo || item.blank) return
      const label = volumeMarks.get(item.entry.id)
      if (!label) return
      out.push({ row: rowLayout?.itemPositions[i]?.row ?? Math.floor(i / cols), label, id: item.entry.id })
    })
    return out
  }, [volumeMarks, items, cols, rowLayout])
  const visibleVolumes = useMemo(
    () => volumes.filter((m) => m.row > virtual.start && m.row < virtual.end),
    [volumes, virtual.start, virtual.end],
  )
  const visibleMonths = useMemo(
    // Row 0 is deliberately skipped: its rule would be drawn in the gap ABOVE
    // the first row, which doesn't exist. The sticky label already says which
    // month you're at when you're at the top.
    () => {
      const taken = new Set(volumes.map((v) => v.row))
      return months.filter((m) => m.row > virtual.start && m.row < virtual.end && !taken.has(m.row))
    },
    [months, volumes, virtual.start, virtual.end],
  )

  // The year of whatever is at the top of the viewport.
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const read = () => {
      const row = Math.floor(el.scrollTop / rowHeight)
      if (rowLayout) {
        const period = rowLayout.rows[Math.min(row, rowLayout.rows.length - 1)]?.period
        setTopYear(period ? String(period.year) : null)
        setTopMonth(period?.label ?? null)
        return
      }
      const position = calendarAtRow(items, cols, row)
      setTopYear(position?.year ?? null)
      setTopMonth(position?.month ?? null)
    }
    read()
    el.addEventListener('scroll', read, { passive: true })
    return () => el.removeEventListener('scroll', read)
  }, [items, cols, rowHeight, rowLayout])

  const scrollToRow = useCallback(
    (row: number) => {
      scrollRef.current?.scrollTo({ top: row * rowHeight, behavior: 'auto' })
    },
    [rowHeight],
  )

  /**
   * The year rail, as something you slide rather than something you tap.
   *
   * It was eleven buttons: to reach 2019 you aimed at a 14px word. What a
   * decade of pages wants is the gesture Photos has — press anywhere on the
   * right edge and run your thumb down it, with the wall following under you
   * and the year reading out as you go.
   *
   * It SNAPS to years rather than scrubbing proportionally, and that is the
   * honest mapping for this rail: the labels are evenly spaced, so a
   * proportional scrub would put 2019 wherever 2019's share of the archive
   * happened to fall and the words beside your thumb would be lying about where
   * you were about to land. Every stop is exactly the year it is standing next
   * to. A tap is the same gesture with no travel, so both work without either
   * being a special case.
   *
   * Measured from the DOM rather than computed: the labels' own boxes are the
   * only thing that knows where they ended up after the rail wrapped, insetted
   * for the notch, or shortened on a small screen.
   */
  const scrubRef = useRef<HTMLElement>(null)
  /*
   * A ref drives the gesture; the state only draws it.
   *
   * `onPointerMove` cannot ask a state variable whether a drag is in progress:
   * the down and the first move can land in the same tick, and React has not
   * re-rendered in between, so the move reads the flag as still false and the
   * first part of the gesture is silently dropped. The ref is true the instant
   * the down fires, which is when the gesture actually starts.
   */
  const scrubbingRef = useRef(false)
  const [scrubbing, setScrubbing] = useState(false)
  const scrubbedTo = useRef<string | null>(null)

  /*
   * Awake while the wall is moving, and for a beat after.
   *
   * On a phone the rail no longer keeps a column of its own — it cost a sixth
   * of the width, for ticks, beside every sentence. It lies over the rows'
   * right edge instead and shows itself the way Photos' scrubber does: when you
   * scroll, which is exactly when you might want to go further than a thumb
   * flick will take you. At rest it is not drawn and takes no taps.
   */
  const [railAwake, setRailAwake] = useState(false)
  useEffect(() => {
    const el = scrollRef.current
    if (!el || !narrow) return
    let timer: number | undefined
    let awake = false
    const wake = () => {
      if (!awake) {
        awake = true
        setRailAwake(true)
      }
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        awake = false
        setRailAwake(false)
      }, 1400)
    }
    el.addEventListener('scroll', wake, { passive: true })
    return () => {
      el.removeEventListener('scroll', wake)
      window.clearTimeout(timer)
    }
  }, [narrow])

  const scrubAt = useCallback(
    (clientY: number) => {
      const rail = scrubRef.current
      if (!rail) return
      let best: { year: string; away: number } | null = null
      for (const stop of rail.querySelectorAll<HTMLElement>('[data-year]')) {
        const box = stop.getBoundingClientRect()
        const away = Math.abs(clientY - (box.top + box.height / 2))
        if (!best || away < best.away) best = { year: stop.dataset.year!, away }
      }
      // Re-scrolling to the year you are already on fights the smooth scroll
      // and pins the wall in place while your thumb keeps moving.
      if (!best || scrubbedTo.current === best.year) return
      scrubbedTo.current = best.year
      scrollToRow(yearRow.get(best.year) ?? 0)
    },
    [scrollToRow, yearRow],
  )

  const itemsRef = useRef(items)
  itemsRef.current = items

  /**
   * Zoom, anchored.
   *
   * The page you were looking at has to stay under your cursor the whole way in
   * and out — without this the wall slides out from under you and the gesture
   * reads as broken rather than as moving closer. We remember which ITEM was at
   * the top of the viewport, then put it back after the new geometry lands.
   */
  const anchorRef = useRef<number | null>(null)

  const zoomBy = useCallback(
    (delta: number) => {
      const el = scrollRef.current
      if (el) {
        const row = Math.floor(el.scrollTop / rowHeight)
        anchorRef.current = rowLayout
          ? firstItemIndexAtRow(rowLayout, row)
          : row * cols
      }
      onZoom(clampZoom(zoom + delta))
    },
    [zoom, onZoom, rowHeight, cols, rowLayout],
  )

  // Layout effect, not an effect: restore the scroll position in the same frame
  // the new geometry paints, or the wall visibly jumps and then corrects itself.
  useLayoutEffect(() => {
    const idx = anchorRef.current
    if (idx === null) return
    anchorRef.current = null
    const el = scrollRef.current
    const row = rowLayout?.itemPositions[idx]?.row ?? Math.floor(idx / cols)
    if (el) el.scrollTop = row * rowHeight
  }, [cols, rowHeight, rowLayout])

  /**
   * Pinch and ⌘-scroll.
   *
   * A native non-passive listener because the handler must `preventDefault` —
   * React's onWheel is registered passively, so the browser would zoom the whole
   * page out from under the app instead.
   */
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      // A trackpad pinch arrives as ctrlKey+wheel; ⌘-scroll is the deliberate
      // keyboard-modified version of the same intent.
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const delta = wheelZoomDelta(e.deltaY, e.deltaMode)
      if (delta !== 0) zoomBy(delta)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [zoomBy])

  /**
   * Open a page.
   *
   * No shared-element transition. It used to morph the card into the leaf it
   * became, which was right while opening a page WAS the wall zoomed in — the
   * card and the leaf were two sizes of one thing. A page is its own view now,
   * so the card had nothing to morph into and the browser animated it sliding
   * off across the screen toward an element that never arrived.
   *
   * A cut is the honest reading of what happens: you are not moving closer to
   * the wall, you are opening something.
   *
   * It also used to swallow the click at reading zoom, on the reasoning that
   * you were already reading. There is no reading zoom now, so every card on
   * the wall opens — one gesture, one outcome, at every distance.
   */
  const openWithTransition = useCallback((entryId: string) => onOpen(entryId), [onOpen])

  /**
   * Keep the wall's place, and bring you back to it.
   *
   * Nothing here may run before the columns are measured. The first commit
   * renders one column at zero width, so a page's row computed then is its
   * index — the fourth page lands four rows down instead of one, and once the
   * scroll has been spent on that frame the real geometry never corrects it.
   */
  const measured = colWidth > 0

  // Remember the page at the top on every scroll, and once more on the way out:
  // a scroll event is delivered with the next frame, so a jump made just before
  // leaving would otherwise go unrecorded. A LAYOUT cleanup, because it runs
  // while the scroller is still in the document — a detached one reads 0.
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el || !measured) return
    const save = () => {
      const row = Math.floor(el.scrollTop / rowHeight)
      const idx = rowLayout ? firstItemIndexAtRow(rowLayout, row) : row * cols
      const item = idx === null ? undefined : itemsRef.current[idx]
      wallPlace = item ? { key: item.key, into: (el.scrollTop - row * rowHeight) / rowHeight } : null
    }
    el.addEventListener('scroll', save, { passive: true })
    return () => {
      el.removeEventListener('scroll', save)
      if (el.isConnected) save()
    }
  }, [measured, rowHeight, cols, rowLayout])

  /**
   * Put the wall back where it was.
   *
   * Re-applied on EVERY geometry change, not once on mount. The wall measures
   * itself twice on the way in — the scrollbar arrives after the first paint,
   * narrows the columns and shortens every card — and a one-shot restore was a
   * few rows adrift by the time it settled. The same rule keeps your place
   * through a window resize, which used to slide the wall out from under you.
   */
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el || !measured) return
    const place = wallPlace
    const at = place ? itemsRef.current.findIndex((it) => it.key === place.key) : -1
    if (!place || at < 0) return
    const row = rowLayout?.itemPositions[at]?.row ?? Math.floor(at / cols)
    el.scrollTop = (row + place.into) * rowHeight
  }, [measured, cols, rowHeight, rowLayout])

  /**
   * Bring the page you were in into view — only if it isn't already.
   *
   * A third of the way down, so what came before it shows too. It used to pin
   * that page to the top edge every time a page opened, which moved the wall
   * under you even when the card you had just tapped was sitting in plain
   * sight.
   */
  const landedRef = useRef<string | null>(null)
  const [hereId, setHereId] = useState<string | null>(null)
  /** Whether the page last open was beside the wall rather than over it. */
  const wasBesideRef = useRef(false)
  const besideShapeRef = useRef('')
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el || !measured) return
    const rowOf = (idx: number) => rowLayout?.itemPositions[idx]?.row ?? Math.floor(idx / cols)
    // Beside a page the wall narrows as it opens and widens as it closes, which
    // moves every card, so it finds the page again in each new shape. A wall
    // that was only covered lands once and is left be.
    if (covered) wasBesideRef.current = beside
    const reshaping = beside || (wasBesideRef.current && hereId === returningId)
    const shape = `${cols}|${rowHeight}`
    const landing = reshaping ? `${returningId}|${shape}` : returningId
    if (!returningId || landedRef.current === landing) return
    const idx = itemsRef.current.findIndex((it) => !it.seam && !it.echo && it.entry.id === returningId)
    if (idx < 0) return
    landedRef.current = landing
    const top = rowOf(idx) * rowHeight
    // A card you tapped on a wall in plain sight must not jump from under your
    // finger, so there most of it showing is enough.
    const sameWall = beside && besideShapeRef.current === shape
    besideShapeRef.current = beside ? shape : ''
    const slack = sameWall ? cardHeight / 2 : 0
    if (top >= el.scrollTop - slack && top + cardHeight <= el.scrollTop + el.clientHeight + slack) return
    el.scrollTop = Math.max(0, top - (el.clientHeight - cardHeight) / 3)
  }, [measured, returningId, covered, beside, hereId, cols, rowHeight, cardHeight, rowLayout])

  /**
   * Where you were, said once.
   *
   * Putting the wall back is half of it; the other half is being able to find
   * the page on it. When a page closes, its card keeps a warm edge for a
   * moment and lets it go — the wall saying "you were here", not asking you
   * to hunt a grid of near-identical rectangles for the one you just left.
   */
  const hereTimer = useRef<number | undefined>(undefined)
  const sayHere = useCallback((id: string) => {
    window.clearTimeout(hereTimer.current)
    setHereId(id)
    hereTimer.current = window.setTimeout(() => setHereId(null), 2400)
  }, [])
  useEffect(() => () => window.clearTimeout(hereTimer.current), [])
  const wasCoveredRef = useRef(covered)
  useEffect(() => {
    const uncovered = wasCoveredRef.current && !covered
    wasCoveredRef.current = covered
    if (uncovered && returningId) sayHere(returningId)
  }, [covered, returningId, sayHere])

  /**
   * A month in the subject band is a map coordinate, not decoration.
   *
   * Prefer the matching page represented by the warm cell. Under a compound
   * filter that page can be inside a collapsed unlit seam, so fall back to the
   * first visible item in the same calendar month. This is calculated against
   * wall items rather than DOM nodes because the destination is usually outside
   * the virtualized window and therefore does not exist in the DOM yet.
   */
  const handledJumpRef = useRef<number | null>(null)
  useLayoutEffect(() => {
    if (!jumpTarget || handledJumpRef.current === jumpTarget.request) return
    const list = itemsRef.current
    let idx = list.findIndex(
      (item) => !item.echo && !item.seam && item.entry.id === jumpTarget.entryId,
    )
    if (idx < 0) {
      idx = list.findIndex((item) => {
        if (item.echo || item.seam || item.blank) return false
        const date = new Date(item.entry.created_at)
        return date.getFullYear() === jumpTarget.year && date.getMonth() === jumpTarget.month
      })
    }
    if (idx < 0) {
      const monthStart = new Date(jumpTarget.year, jumpTarget.month, 1).getTime()
      const monthEnd = new Date(jumpTarget.year, jumpTarget.month + 1, 1).getTime()
      idx = list.findIndex((item) => {
        if (!item.seam) return false
        const from = new Date(item.seam.fromIso).getTime()
        const to = new Date(item.seam.toIso).getTime()
        return from < monthEnd && to >= monthStart
      })
    }
    if (idx < 0) return
    const row = rowLayout?.itemPositions[idx]?.row ?? Math.floor(idx / cols)
    const el = scrollRef.current
    if (jumpTarget.here && el) {
      el.scrollTop = Math.max(0, row * rowHeight - (el.clientHeight - cardHeight) / 3)
      if (list[idx]?.entry.id === jumpTarget.entryId) sayHere(jumpTarget.entryId)
    } else {
      el?.scrollTo({ top: row * rowHeight, behavior: 'smooth' })
    }
    // Layout measurement can change the column count immediately after mount.
    // Consume the request on the next frame so that correction gets one chance
    // to use the measured geometry, without making a later resize snap back.
    const frame = requestAnimationFrame(() => {
      handledJumpRef.current = jumpTarget.request
    })
    return () => cancelAnimationFrame(frame)
  }, [jumpTarget, cols, rowHeight, cardHeight, rowLayout, sayHere])

  const focusCard = useCallback((key: string): boolean => {
    const node = gridRef.current?.querySelector<HTMLElement>(
      `[data-wall-key="${CSS.escape(key)}"]`,
    )
    node?.focus()
    return Boolean(node)
  }, [])

  const marqueeRef = useRef<HTMLDivElement>(null)
  const marquee = useWallMarquee({
    scrollRef,
    marqueeRef,
    orderIds,
    selectedIds,
    setSelectedIds: multi.setSelectedIds,
    setAnchor,
    clearSelection,
    focusCard,
    onStart: () => {
      setPhase({ kind: 'closed' })
      setBulkPhase({ kind: 'closed' })
    },
  })

  /**
   * Move the roving focus.
   *
   * Scroll first, then focus, because windowing may not have mounted the target
   * yet. The common case by far is a neighbour that is already on screen, so try
   * synchronously and only wait a frame when the card genuinely isn't there —
   * one arrow key should not cost a frame, and `requestAnimationFrame` does not
   * fire at all while the document is hidden, which would strand the focus ring
   * on a card the user has already arrowed away from.
   */
  const moveFocus = useCallback(
    (next: number): WallItem | null => {
      const list = itemsRef.current
      const clamped = Math.max(0, Math.min(list.length - 1, next))
      setFocusIdx(clamped)
      const row = rowLayout?.itemPositions[clamped]?.row ?? Math.floor(clamped / cols)
      const el = scrollRef.current
      if (el) {
        const top = row * rowHeight
        if (top < el.scrollTop) el.scrollTo({ top, behavior: 'auto' })
        else if (top + cardHeight > el.scrollTop + wallViewportHeight(el)) {
          el.scrollTo({ top: top + cardHeight - wallViewportHeight(el), behavior: 'auto' })
        }
      }
      const item = list[clamped] ?? null
      if (item && !focusCard(item.key)) {
        requestAnimationFrame(() => focusCard(item.key))
      }
      return item
    },
    [cols, rowHeight, cardHeight, focusCard, rowLayout],
  )

  const openMenuAt = useCallback(
    (entryId: string, x: number, y: number) => {
      const entry = entries.find((e) => e.id === entryId)
      if (!entry) return
      const bulk = selectedRef.current
      // Right-clicking inside a multi-selection acts on the whole selection —
      // right-clicking outside one acts on the card under the cursor.
      if (bulk.length > 1 && bulk.some((e) => e.id === entryId)) {
        setPhase({ kind: 'closed' })
        setBulkPhase({ kind: 'menu', entries: bulk, x, y })
      } else {
        setBulkPhase({ kind: 'closed' })
        setPhase({ kind: 'menu', entry, x, y })
      }
    },
    [entries],
  )

  /**
   * Delete, then put the focus somewhere sensible.
   *
   * `nextEntryIdAfterDelete` picks the survivor the way the list did — the entry
   * that slides into the deleted one's place — which on a grid means the card
   * that is now physically where your eye already is.
   */
  const deleteAndRestoreFocus = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return
      const nextId = nextEntryIdAfterDelete(orderIds, ids)
      onDeleteEntries(ids, nextId ?? null)
      endRange()
      if (nextId) {
        navigateTo(nextId, 'single')
        setAnchor(nextId)
        // A frame, unconditionally: the card that slides into the gap does not
        // exist until the deletion has re-rendered the wall.
        requestAnimationFrame(() => focusCard(nextId))
      } else {
        clearSelection()
      }
    },
    [orderIds, onDeleteEntries, endRange, navigateTo, setAnchor, clearSelection, focusCard],
  )

  const handleMenuAction = useCallback(
    (action: EntryMenuAction, entry: Entry) => {
      if (action === 'delete') {
        deleteAndRestoreFocus([entry.id])
        closeMenu()
        return
      }
      onMenuAction(action, entry)
      closeMenu()
    },
    [deleteAndRestoreFocus, onMenuAction, closeMenu],
  )

  /*
   * A narrow row's trailing swipe (useRowSwipe): the long-press menu's verbs,
   * one drag away. Delete… goes through the same confirmation the menu's does —
   * a swipe can ask to delete a page, never delete one.
   */
  const touch = useMediaQuery('(pointer: coarse)')
  const rowSwipe = useRowSwipe({
    enabled: touch && rows,
    scrollRef,
    onAction: (entryId, action) => {
      const entry = entries.find((e) => e.id === entryId)
      if (!entry) return
      setBulkPhase({ kind: 'closed' })
      if (action === 'delete') setPhase({ kind: 'confirm', entry })
      else handleMenuAction(action, entry)
    },
  })

  const handleBulkAction = useCallback(
    async (action: EntryBulkAction, bulk: Entry[]) => {
      try {
        switch (action) {
          case 'copy-text':
            await copyEntriesText(bulk)
            break
          case 'copy-markdown':
            await copyEntriesMarkdown(bulk)
            break
          case 'export-zip':
            await exportEntriesZip(bulk)
            break
          case 'delete':
            deleteAndRestoreFocus(bulk.map((e) => e.id))
            break
        }
      } catch {
        /* the parent surfaces load errors for delete */
      }
      closeBulkMenu()
    },
    [deleteAndRestoreFocus, closeBulkMenu],
  )

  const onCardFocus = useCallback((key: string) => {
    const idx = itemsRef.current.findIndex((it) => it.key === key)
    if (idx >= 0) setFocusIdx(idx)
  }, [])

  /**
   * Keys, scoped to the grid.
   *
   * Shift-extension routes through `moveFocus` rather than doing its own scroll
   * maths, because `moveFocus` is the one place that knows the target may not be
   * mounted yet.
   */
  const onCardKeyDown = useCallback(
    (key: string, e: React.KeyboardEvent) => {
      const list = itemsRef.current
      const base = list.findIndex((it) => it.key === key)
      if (base < 0) return
      const wall = scrollRef.current
      const visibleRows = Math.max(1, Math.floor((wall ? wallViewportHeight(wall) : 0) / rowHeight))

      const land = (next: number) => {
        e.preventDefault()
        const landed = moveFocus(next)
        if (!landed || landed.echo || landed.blank) return
        if (e.shiftKey) {
          if (!multi.rangePivotId) beginRange(list[base]?.entry.id ?? landed.entry.id)
          selectRangeTo(landed.entry.id)
        }
      }

      switch (e.key) {
        case 'ArrowRight':
          return land(base + 1)
        case 'ArrowLeft':
          return land(base - 1)
        case 'ArrowDown':
          return land(
            rowLayout
              ? itemIndexByRowOffset(rowLayout, base, 1)
              : base + cols,
          )
        case 'ArrowUp':
          return land(
            rowLayout
              ? itemIndexByRowOffset(rowLayout, base, -1)
              : base - cols,
          )
        case 'PageDown':
          return land(
            rowLayout
              ? itemIndexByRowOffset(rowLayout, base, visibleRows)
              : base + cols * visibleRows,
          )
        case 'PageUp':
          return land(
            rowLayout
              ? itemIndexByRowOffset(rowLayout, base, -visibleRows)
              : base - cols * visibleRows,
          )
        case 'Home':
          return land(0)
        case 'End':
          return land(list.length - 1)
        case 'Enter':
        case ' ': {
          e.preventDefault()
          const item = list[base]!
          // Enter on a seam opens the run back up rather than opening the one
          // page that happens to sit at its head.
          if (item.seam) setExpandedSeams((prev) => new Set(prev).add(item.key))
          else if (item.blank) onNew?.()
          else openWithTransition(item.entry.id)
          return
        }
        case 'Escape':
          if (selectedIds.size === 0) return
          e.preventDefault()
          clearSelection()
          return
        case 'Backspace':
        case 'Delete': {
          e.preventDefault()
          const bulk = selectedRef.current
          // Any explicit selection wins over the focused card — after a ⌘-click
          // deselects, focus stays on a page that is no longer chosen.
          if (bulk.length >= 1) {
            setBulkPhase({ kind: 'confirm', entries: bulk })
            return
          }
          // A seam is not a page. Deleting "47 pages" from a keystroke aimed at
          // a placeholder is not a thing anyone should be able to do by accident.
          const item = list[base]!
          if (item.seam || item.blank) return
          setPhase({ kind: 'confirm', entry: item.entry })
          return
        }
        default:
          // ⌘A over a grid of your own pages is what everyone expects it to be.
          if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
            e.preventDefault()
            multi.setSelectedIds(new Set(orderIds))
          }
      }
    },
    [
      cols,
      rowHeight,
      rowLayout,
      moveFocus,
      beginRange,
      selectRangeTo,
      clearSelection,
      selectedIds.size,
      openWithTransition,
      onNew,
      orderIds,
      multi,
    ],
  )

  return (
    <div className="pg__wall-wrap">
      <div
        className="pg__scroll"
        ref={scrollRef}
        onPointerDown={marquee.onPointerDown}
        onTouchStart={rowSwipe.onTouchStart}
        onClickCapture={(e) => {
          rowSwipe.onClickCapture(e)
          if (!e.isPropagationStopped()) marquee.onClickCapture(e)
        }}
      >
        <div ref={marqueeRef} className="pg__marquee" hidden aria-hidden />
        <div
          ref={gridRef}
          className="pg__grid"
          role="grid"
          aria-label="Your pages"
          data-cols={cols}
          /* The fold lane is reserved for the whole wall or not at all: a lane
             that appeared only on folded rows would step the date column in and
             out down the page, and a column of dates is read down. */
          data-folds={folds ? 'true' : undefined}
          /* The same rule for the prints: one lane for the whole wall, so they
             line up down the list and the markings beside them never step. */
          data-photos={photoLane ? 'true' : undefined}
          aria-multiselectable
          style={{
            gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
            rowGap: `${spec.gap}px`,
            columnGap: `${columnGap}px`,
            paddingTop: virtual.topSpacer,
            paddingBottom: virtual.bottomSpacer,
            position: 'relative',
            // CSS reads the card height from here so the windowing math above
            // stays the only definition of it.
            ['--pg-card-h' as string]: `${cardHeight}px`,
            // And the prose size, from the same spec as the line budget, so the
            // lines a card is handed are the lines it has room for.
            ['--pg-card-text' as string]: `${spec.textRem}rem`,
            // The spine between two open pages is drawn from the gutter.
            ['--pg-gutter' as string]: `${spec.gap}px`,
          }}
        >
          {/*
            Card-mode month rules, in the gutter.
            Dense rows render equal-height section rows in this same flow, while
            card mode keeps these non-structural hints from changing its geometry.

            Not on a phone. The gutter there is one pixel, so the rule had
            nowhere to sit but across the last line of the row above it — and it
            was marking a boundary the reader can already see, because a phone
            row states its own month in the date line ("AUG 24" over "JUL 28").
            A label drawn through someone's sentence to repeat what the sentence
            is sitting next to is worse than no label.
          */}
          {(narrow ? [] : visibleVolumes).map((m) => (
            <span key={`vol-${m.id}`} className="pg__volume-rule" style={{ top: `${(m.row - virtual.start) * rowHeight}px` }}>
              <button type="button" onClick={() => onVolumeMark?.(m.id)}>
                {m.label}
              </button>
            </span>
          ))}
          {(narrow ? [] : visibleMonths).map((m) => (
            <span
              key={`${m.year}-${m.month}`}
              className="pg__month-rule"
              style={{ top: `${(m.row - virtual.start) * rowHeight}px` }}
              aria-hidden
            >
              {m.label}
            </span>
          ))}

          {visibleCells.map((cell) => {
            if (cell.kind === 'section') {
              return (
                <div
                  key={cell.row.key}
                  className="pg__section"
                  data-current-week={cell.row.period.currentWeek ? 'true' : undefined}
                  aria-label={cell.row.period.label}
                >
                  <span>{cell.row.period.label}</span>
                </div>
              )
            }
            const { item, itemIndex: idx } = cell
            const fold = cell.fold ? (
              <WallFold
                item={cell.fold.item}
                focused={cell.fold.itemIndex === focusIdx}
                onFocus={onCardFocus}
                onKeyDown={onCardKeyDown}
                onExpand={(key) => setExpandedSeams((prev) => new Set(prev).add(key))}
              />
            ) : null
            if (item.blank) {
              const blankTab = idx === focusIdx || (focusIdx < 0 && idx === 0) ? 0 : -1
              return rows ? (
                <BlankPageRow
                  key={item.key}
                  wallKey={item.key}
                  dateIso={item.entry.created_at}
                  tabIndex={blankTab}
                  onFocus={onCardFocus}
                  onKeyDown={onCardKeyDown}
                  onNew={() => onNew?.()}
                />
              ) : (
                <BlankPageCard
                  key={item.key}
                  wallKey={item.key}
                  dateIso={item.entry.created_at}
                  tabIndex={blankTab}
                  onFocus={onCardFocus}
                  onKeyDown={onCardKeyDown}
                  onNew={() => onNew?.()}
                />
              )
            }
            if (item.seam) {
              const { count, fromIso, toIso } = item.seam
              return (
                <button
                  key={item.key}
                  type="button"
                  className="pg__seam"
                  data-wall-key={item.key}
                  tabIndex={idx === focusIdx || (focusIdx < 0 && idx === 0) ? 0 : -1}
                  onFocus={() => onCardFocus(item.key)}
                  onKeyDown={(e) => onCardKeyDown(item.key, e)}
                  onClick={() =>
                    setExpandedSeams((prev) => new Set(prev).add(item.key))
                  }
                  title="Show these pages"
                >
                  <span className="pg__seam-edges" aria-hidden />
                  <span className="pg__seam-n">{seamLabel(count, fromIso, toIso)}</span>
                </button>
              )
            }
            if (rows) {
              const currentWeek =
                !item.echo && isCurrentCalendarWeek(item.entry.created_at)
              const row = (
                <PageRow
                  key={item.key}
                  wallKey={item.key}
                  entryId={item.entry.id}
                  dateIso={item.entry.created_at}
                  excerpt={excerptFor(item.entry)}
                  match={match}
                  dim={lit !== null && !lit.has(item.entry.id)}
                  active={item.entry.id === activeId && !item.echo}
                  here={!item.echo && item.entry.id === hereId}
                  selected={!item.echo && selectedIds.has(item.entry.id)}
                  context={!item.echo && item.entry.id === menuTargetId}
                  today={item.entry.id === todayId}
                  currentWeek={currentWeek}
                  echo={item.echo}
                  markings={rowMarkings.get(item.entry.id) ?? EMPTY_KINDS}
                  photos={photosFor(item.entry)}
                  onPeek={peekOn ? onPeek : undefined}
                  tabIndex={idx === focusIdx || (focusIdx < 0 && idx === 0) ? 0 : -1}
                  onFocus={onCardFocus}
                  onKeyDown={onCardKeyDown}
                  onOpen={openWithTransition}
                  onEdit={onEdit}
                  onClick={multi.handleRowClick}
                  onOpenMenu={openMenuAt}
                />
              )
              // Only a folded row is wrapped. An unwrapped row is a grid item
              // in its own right, and wrapping every one of them to hold a mark
              // most of them don't have is 3,500 elements for nothing.
              return fold ? (
                <div className="pg__cell" key={item.key}>
                  {fold}
                  {row}
                </div>
              ) : (
                row
              )
            }
            return (
              <PageCard
                key={item.key}
                wallKey={item.key}
                entryId={item.entry.id}
                dateIso={item.entry.created_at}
                excerpt={excerptFor(item.entry)}
                maxLines={cardLines}
                match={match}
                dim={lit !== null && !lit.has(item.entry.id)}
                active={item.entry.id === activeId && !item.echo}
                here={!item.echo && item.entry.id === hereId}
                selected={!item.echo && selectedIds.has(item.entry.id)}
                context={!item.echo && item.entry.id === menuTargetId}
                echo={item.echo}
                markings={rowMarkings.get(item.entry.id)}
                photos={photosFor(item.entry)}
                tabIndex={idx === focusIdx || (focusIdx < 0 && idx === 0) ? 0 : -1}
                onFocus={onCardFocus}
                onKeyDown={onCardKeyDown}
                onOpen={openWithTransition}
                onEdit={onEdit}
                onClick={multi.handleRowClick}
                onOpenMenu={openMenuAt}
              />
            )
          })}
        </div>
      </div>

      {/*
        Where you are — the year like a thumb in the book, the month like a
        finger on the page. One stacked block so the two can't collide as the
        numeral resizes with the viewport.
      */}
      {topYear ? (
        <div className="pg__where" aria-hidden>
          <span className="pg__year">{topYear}</span>
          {topMonth ? <span className="pg__month-now">{topMonth}</span> : null}
        </div>
      ) : null}

      {years.length > 1 ? (
        <nav
          className="pg__scrub"
          ref={scrubRef}
          aria-label="Jump to a year"
          data-scrubbing={scrubbing ? 'true' : undefined}
          data-awake={railAwake || scrubbing ? 'true' : undefined}
          // Pointer events, not touch: one path serves a thumb, a mouse drag and
          // a stylus, and pointer capture is what keeps the gesture alive when
          // the thumb wanders off the rail — which on a 40px-wide strip it does
          // constantly.
          onPointerDown={(e) => {
            e.preventDefault()
            // Capture can throw when the pointer is already gone — a tap fast
            // enough that the up landed before React dispatched the down. The
            // scrub still works without it; only the off-rail travel is lost.
            try {
              e.currentTarget.setPointerCapture(e.pointerId)
            } catch {
              /* not capturable — carry on uncaptured */
            }
            scrubbedTo.current = null
            scrubbingRef.current = true
            setScrubbing(true)
            scrubAt(e.clientY)
          }}
          onPointerMove={(e) => {
            if (!scrubbingRef.current) return
            scrubAt(e.clientY)
          }}
          onPointerUp={() => {
            scrubbingRef.current = false
            setScrubbing(false)
          }}
          onPointerCancel={() => {
            scrubbingRef.current = false
            setScrubbing(false)
          }}
        >
          {years.map((y) => (
            /*
              A button still, so the rail is reachable and operable from a
              keyboard — the pointer gesture is an addition to that, not a
              replacement for it. Pointer events are handled on the rail rather
              than per-stop because a drag crosses all of them.
            */
            <button
              key={y}
              type="button"
              className="pg__scrub-y"
              data-year={y}
              data-on={y === topYear ? 'true' : undefined}
              onClick={() => scrollToRow(yearRow.get(y) ?? 0)}
            >
              {/*
                The numeral in its own element, so a phone can fade it out
                without the rail losing the width it will need when the thumb
                lands — see the narrow rule in Pages.css. Beside a cursor it is
                simply the label, always on.
              */}
              <span className="pg__scrub-n">{y}</span>
            </button>
          ))}
        </nav>
      ) : null}

      {/*
        Floating over the wall rather than tucked into a panel header. The old
        bulk bar needed a whole separate canvas component to be legible in a
        260px sidebar; here there is room for it to simply be where the pages
        are.
      */}
      {selectedEntries.length >= 1 ? (
        <div className="pg__selection">
          <EntrySelectionBar
            layout="wall"
            count={selectedEntries.length}
            onCopyText={() => void copyEntriesText(selectedEntries)}
            onCopyMarkdown={() => void copyEntriesMarkdown(selectedEntries)}
            onExportZip={() => void exportEntriesZip(selectedEntries)}
            onDelete={() => setBulkPhase({ kind: 'confirm', entries: selectedEntries })}
            onClear={clearSelection}
          />
        </div>
      ) : null}

      <EntryContextMenu
        phase={phase}
        onClose={closeMenu}
        onAction={handleMenuAction}
        onRequestDelete={(entry) => setPhase({ kind: 'confirm', entry })}
        sheet={narrow}
      />
      <EntryBulkMenu
        phase={bulkPhase}
        onClose={closeBulkMenu}
        onAction={(action, bulk) => void handleBulkAction(action, bulk)}
        onRequestDelete={(bulk) => setBulkPhase({ kind: 'confirm', entries: bulk })}
      />
      {peek && peekOn ? <PhotoPeek key={peek.entryId} photos={peek.photos} anchor={peek.anchor} /> : null}
      {rowSwipe.tray}
    </div>
  )
}
