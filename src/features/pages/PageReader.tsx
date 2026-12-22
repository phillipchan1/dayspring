import { drawReaderQuotes } from './readerQuotes'
import { formatDateline } from '@/lib/dateline'
import { SCRIPTURE_RITUALS } from '@/lib/writerWords'
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { findAnchorBlock } from './readerAnchor'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useEdgeSwipeBack } from './edgeSwipe'
import { colophonLines, formatColophon } from '@/lib/circumstances'
import { renderMarkdown } from '@/lib/markdown'
import { passagesForEntry } from '@/lib/remember'
import { parseSpiritualBlocks } from '@/lib/spiritualBlocks'
import { MarkGlyph } from '@/components/MarkGlyph'
import { MARK_KIND } from '@/lib/markKinds'
import type { PageMarking } from '@/lib/spiritual'
import type { Entry, SpiritualItemType } from '@/lib/types'
import { paintMatches } from './paintMatches'
import { paintQuotes } from './paintQuotes'
import { drawMarkings, flatten, sortMarkings } from './pageMarkings'
import { pageExcerpt } from './pageExcerpt'
import { pageFacts } from './pageFacts'
import { hydrateReadAttachments, type ReadLookPhoto } from './readAttachments'
import { PhotoViewer } from '@/features/photos/PhotoViewer'
import { swipeTurn } from './swipeTurn'
import { ritualMovementAt } from './readerRitual'
import { ritualEntryShape } from '@/editor/practices/ritualDocument'

/** The neighbour's date — short, because it is read at a glance and side-on. */
function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

/**
 * What the margin column needs past the end of the text, in rem: the 2.25rem
 * gap, the 11rem column, and a 1.5rem gutter of its own so it never sits on
 * the edge of the screen. Mirrors `.pg-read1__margin` in Pages.css.
 */
const MARGIN_NEEDS_REM = 2.25 + 11 + 1.5

/** An element's left edge from layout alone — transforms (a turn, a swipe) ignored. */
function layoutLeft(el: HTMLElement): number {
  let x = 0
  for (let n: HTMLElement | null = el; n; n = n.offsetParent as HTMLElement | null) {
    x += n.offsetLeft + n.clientLeft
  }
  return x
}

/** How many lines of a neighbour show through at the edge. */
const EDGE_LINES = 8

/** Whether the neighbours' leaves have been introduced yet this session. */
let leavesIntroduced = false

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  })
}

/**
 * A page the editor is handing back.
 *
 * Leaving the editor lands on the page that was being written, and that is the
 * one arrival where the reader must not make an entrance: the words are already
 * on screen, so a page that fades up from nothing (or, on a phone, slides in
 * from the right) shows the wall through them on the way. See `leaveEditorUp`
 * in JournalScreen, and `[data-arrive]` in Pages.css.
 */
export interface ReaderArrival {
  id: string
  /** `morph`: a view transition carries the words across. `swipe`: the editor was dragged off, and the page is what was under it. */
  how: 'morph' | 'swipe'
  /**
   * The place the writer was at: a line that was on screen (`anchorKey` of its
   * source, and where it sat in viewport px), and how far down the entry the
   * editor was scrolled, 0–1, for when the line cannot be found on the page.
   * The page opens scrolled so the line sits where it was. Null: open at the top.
   *
   * `inset` is how far below the top of the editor's column that line began —
   * the half of `--entry-handoff-shift` only the editor can measure.
   */
  at: { key: string; top: number; along: number; inset: number } | null
}

/**
 * One page, open.
 *
 * ── Why this is its own view, and not the wall ──────────────────────────────
 *
 * Opening a page used to BE the wall, zoomed in and scrolled to that page.
 * That was the plan's own idea and it is wrong in the hand for two reasons.
 *
 * The wall keeps every cell the same size, so a page longer than one cell
 * continued onto the next leaf — which is right when you are moving along a
 * shelf reading spines, and wrong when you have asked for one page. You get a
 * page that ends mid-sentence and resumes below a gap, with the next day's
 * writing waiting underneath. It is a paginated view of something nobody asked
 * to have paginated.
 *
 * And it moved the zoom, which is a persisted setting, so opening one page
 * quietly changed how the whole wall looked afterwards. Reading something is
 * not a statement about how you like your shelf arranged.
 *
 * So opening a page is a page: the whole of it, top to bottom, scrolling the
 * way a document scrolls. The wall keeps its own zoom, untouched, and is
 * exactly as you left it when you come back.
 *
 * Everything on it is still only the writer's: their words, their date, their
 * markings, and the circumstances of the writing (hour, place, weather — facts
 * about the room, not a title we invented). No summary. The way out lives in
 * the header, not over the writing. The lit words are not an exception: they
 * are the writer's own words, lit.
 */
export function PageReader({
  bar,
  entry,
  markQuotes,
  markings,
  match,
  firstLineTitle,
  onEdit,
  onRitualThread,
  onBack,
  beside = false,
  onAround,
  newer,
  older,
  onTurn,
  leaves,
  onMenu,
  arrival,
}: {
  /**
   * The reader's own bar — the way out, the way in, and the way along.
   *
   * Passed in rather than built here because on a pointer it belongs to the
   * surface header, where the wall is still visible behind it. On a phone this
   * IS the view, so the bar travels inside it: see `readerBar` in PagesView.
   * Null on a pointer, where the header has already rendered it.
   */
  bar: React.ReactNode
  entry: Entry
  markQuotes: string[]
  /**
   * What the page carries, with the sentences it was made of.
   *
   * A marking used to be a page-level boolean with no words, so "Tiffany and
   * Scripture" could only mean "both true somewhere here" and an opened page
   * had nothing to show for it. With the text, the ones the page actually says
   * are drawn where they sit and the rest go to the margin (see
   * `pageMarkings.ts`).
   */
  markings: readonly PageMarking[]
  /**
   * The lit subjects, for painting the matched words. Null when nothing is lit.
   *
   * Without this, opening a page from a filtered wall dropped the highlighting
   * the card had: you searched for a name, saw it on the card, clicked in, and
   * the page looked like every other page. The word that made this page appear
   * has to still be visible on it, or the filter has no through line.
   */
  match: RegExp | null
  firstLineTitle: boolean
  /**
   * Open the page to write on. For a ritual page, `startAt` is the movement
   * whose answer was clicked, so the rail opens right there.
   */
  onEdit: (entryId: string, startAt?: number) => void
  /** Every answer given to this ritual — the thread. Absent in previews. */
  onRitualThread?: (practice: string) => void
  /** Back to the list this page was opened from. */
  onBack: () => void
  /** The page is beside the wall rather than over it (iPhone Duo). */
  beside?: boolean | undefined
  /**
   * The wall around this page — what else was going on then.
   *
   * The date is the door, because it is already the one thing on the page that
   * answers "when". Absent where there is no wall to go back to (previews).
   */
  onAround?: () => void
  /**
   * The pages either side of this one, IN THE SET YOU CAME FROM.
   *
   * With a subject lit, the page after this one is the next page that carries
   * the subject — not the next page you wrote. Handing someone a neighbour
   * without saying which of those it is makes the archive feel like it is
   * skipping, so the dates are printed on the edges.
   */
  newer: Entry | null
  older: Entry | null
  onTurn: (entryId: string) => void
  /** Settings → show a sliver of the pages either side. Desktop only. */
  leaves: boolean
  /**
   * Open the page's menu at a point — what a right-click on the page asks for.
   * Absent in previews, where a right-click is simply the browser's.
   */
  onMenu?: (x: number, y: number) => void
  /** Set when the editor is handing this page back. Read once, on mount. */
  arrival?: ReaderArrival | null
}) {
  /*
   * Touch changes two things about this page, and both are about there being
   * exactly one place a page is read.
   *
   * A pointer can rest on the page without pressing it, so "click the page to
   * write on it" costs a mouse nothing. A finger cannot: on a phone every tap
   * meant for scrolling, for dismissing the keyboard, for nothing at all threw
   * the reader into the editor — a second full-screen view of the same entry,
   * arrived at by accident. So on touch the page is only a page, and `Write` in
   * the header is the way in.
   *
   * And the way out becomes a gesture — rightward, and only rightward.
   *
   * It used to answer to either direction, on the reasoning that Android's back
   * gesture comes off either edge. That is true of the SYSTEM gesture and not
   * of a view inside an app: nothing on either platform pops a pushed view by
   * dragging it further left. What the extra direction actually bought was a
   * reader that fell off the screen whenever a thumb drifted sideways, and one
   * that left leftward — away from the list it came from — while claiming to be
   * going back to it. A view that came in from the right goes out to the right,
   * and the wall showing through behind it says where that is.
   *
   * And only from the leading edge (`useEdgeSwipeBack`). It used to come off
   * the whole page, which meant the prose had to be taken out of hit-testing
   * to keep WebKit's text recogniser from swallowing the drag — and nobody
   * could select or copy their own words. The edge strip is how UIKit settles
   * the same conflict, and it gives the page back its text.
   *
   * Nothing else animates this away — the reader is simply unmounted — so the
   * gesture carries it off the screen before it says it is done.
   */
  const touch = useMediaQuery('(pointer: coarse)')
  const back = useEdgeSwipeBack({
    onBack,
    // Beside the wall there is nothing under the page to go back to, and its
    // leading edge is the fold, in the middle of the screen.
    enabled: touch && !beside,
    // Dragging a selection handle is a horizontal gesture too, and copying a
    // sentence out of a page is the other thing this view is for.
    guard: () => {
      const sel = window.getSelection()
      return !sel || sel.isCollapsed
    },
  })
  /*
   * The neighbours' leaves slide in from their own edges the first time a page
   * is opened in a session, which is when they need introducing. After that
   * they are known, and a slide on every open is an entrance replaying on a
   * surface somebody visits all day (DESIGN_PRINCIPLES N3) — so they fade.
   */
  const [firstLeaves] = useState(() => {
    if (!leaves || touch || leavesIntroduced) return false
    leavesIntroduced = true
    return true
  })
  /*
   * The whole page, marking blocks included. `renderMarkdown` draws each
   * fence where it was written — the verse set apart with its citation, a
   * prayer as the writer's own lines — rather than as raw fenced code. They
   * used to be stripped here, which left a scripture in a ritual's After
   * looking like it had vanished (see `revealMarkingsForDisplay`).
   */
  const renderedMarkdown = entry.body_markdown ?? ''
  const html = useMemo(
    () => renderMarkdown(renderedMarkdown, { asTitle: firstLineTitle }),
    [renderedMarkdown, firstLineTitle],
  )
  /*
   * The same object for the same html. React compares `dangerouslySetInnerHTML`
   * by identity, so a fresh `{ __html }` on every render rewrote the body on
   * ANY re-render — wiping the marks, quotes and photos the layout effect below
   * painted into it, with nothing to put them back (its deps had not changed).
   */
  const bodyHtml = useMemo(() => ({ __html: html }), [html])
  /*
   * The circumstances, twice over, and deliberately in two shapes.
   *
   * `colophon` is still the one-line form, because a photo's verso is one line
   * (see `hydrateReadAttachments`). `facts` is the same parts as a column, for
   * the rail — where a dot-joined string wraps at arbitrary places.
   */
  const colophon = formatColophon(entry.created_at, entry.circumstances)
  const facts = useMemo(
    () => [...colophonLines(entry.created_at, entry.circumstances), ...pageFacts(entry)],
    [entry],
  )

  /**
   * Light the lit words, after the markdown is on the page.
   *
   * The body is rendered HTML, so the matches cannot be wrapped in the string —
   * a subject called "img" or "class" would rewrite the markup. `paintMatches`
   * walks text nodes instead, which can only ever touch what the writer wrote.
   *
   * The `innerHTML` reset is what makes this idempotent. React skips the DOM
   * write when `html` is unchanged, so a previous pass's `<mark>`s would still
   * be sitting there when the subject changes; restoring the pristine markup
   * first means the paint is always applied to a clean page rather than layered
   * onto the last one.
   */
  /**
   * The markings this page says out loud, and the ones it doesn't.
   *
   * A declared `/pray` or `/scripture` is on the page where it was written, so
   * it never belongs in the margin, whether or not its row has arrived yet,
   * or exists at all. Nor does a sentence harvested from inside one: the
   * block already carries it, and the rail would only say it twice.
   */
  const { inProse, loose } = useMemo(() => {
    const declared = parseSpiritualBlocks(entry.body_markdown ?? '')
    const ids = new Set(declared.map((b) => b.id))
    const said = declared.map((b) => flatten(b.content)).filter(Boolean)
    const sorted = sortMarkings(
      entry.body_markdown,
      markings.filter((m) => !ids.has(m.id)),
    )
    return {
      inProse: sorted.inProse,
      loose: sorted.loose.filter((m) => {
        const key = flatten(m.content)
        return !said.some((s) => s.includes(key))
      }),
    }
  }, [entry.body_markdown, markings])

  /** A photo opened to look at, with the set it was put with. Reading only: no captions typed here. */
  const [look, setLook] = useState<{ photos: ReadLookPhoto[]; index: number } | null>(null)

  const bodyRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = bodyRef.current
    if (!el) return
    el.innerHTML = html
    paintQuotes(el, markQuotes, 'pg-read1__saved-mark')
    paintMatches(el, match, 'pg-read1__lit')
    drawMarkings(el, inProse)
    // A scripture ritual's quotes, lit back into its passage (readerQuotes.ts).
    const scripture = /<!--\s*ritual:name:(.+?)\s*-->/.exec(entry.body_markdown ?? '')
    const undraw = drawReaderQuotes(el, scripture != null && SCRIPTURE_RITUALS.includes(scripture[1]!.trim()))
    const unhydrate = hydrateReadAttachments(el, renderedMarkdown, undefined, {
      verso: colophon,
      onLook: (photos, index) => setLook({ photos, index }),
    })
    return () => {
      undraw()
      unhydrate?.()
    }
  }, [html, renderedMarkdown, markQuotes, match, inProse, colophon, entry.body_markdown])

  /*
   * Whether the margin column fits BESIDE the writing, measured rather than
   * guessed.
   *
   * It used to be a viewport query (72.5rem), and a viewport query cannot see
   * the two things that decide it: the app's own rail, which takes 3–4rem off
   * the left of every screen, and the writer's measure, which runs 32–60rem.
   * On an iPad in landscape with a wide measure the query said "fits" and the
   * column ran off the right-hand edge — "Pasadena, Los Ang" — on exactly the
   * device where there is no hover or horizontal scroll to get it back.
   *
   * So it is asked of the page itself: from the right edge of the text to the
   * edge of the reader, is there room for the gap, the column and a gutter of
   * its own? The neighbours' faint leaves are not counted — they never were,
   * and the column may lie over their edge. Layout offsets, not client rects,
   * so a page mid-turn or mid-swipe measures where it will land.
   */
  const slideRef = useRef<HTMLDivElement>(null)
  const colsRef = useRef<HTMLDivElement>(null)
  const [marginUnder, setMarginUnder] = useState(false)
  useLayoutEffect(() => {
    const slide = slideRef.current
    const cols = colsRef.current
    if (!slide || !cols) return
    const fit = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
      const colsEnd = layoutLeft(cols) + cols.offsetWidth
      const limit = layoutLeft(slide) + slide.clientWidth
      setMarginUnder(limit - colsEnd < MARGIN_NEEDS_REM * rem)
    }
    fit()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(fit)
    ro.observe(slide)
    ro.observe(cols)
    return () => ro.disconnect()
  }, [entry.id])

  /*
   * Handed back from the editor: already here, and where the writing was.
   *
   * Latched, because the attribute has to outlive the prop — taking it off
   * would hand `.pg-read1` its entrance animation back, and it would play.
   *
   * The scroll is set from a line, not copied from the editor's scroller: the
   * two surfaces head the page differently, so equal offsets put the words a
   * few dozen pixels apart and the handoff would visibly travel (readerAnchor.ts
   * has the rest). After the body effect above, so the page has its words.
   */
  const [arrived] = useState(() => (arrival && arrival.id === entry.id ? arrival : null))
  useLayoutEffect(() => {
    const slide = slideRef.current
    const body = bodyRef.current
    const at = arrived?.at
    if (!slide || !body || !at) return
    const blocks = [...body.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6, p, li, pre')]
    const hit =
      blocks[findAnchorBlock(at.key, blocks.map((b) => b.textContent ?? ''), at.along * blocks.length)]
    // `+ scrollTop`: where the line would be on an unscrolled page, so running
    // twice (StrictMode) lands in the same place rather than back at the top.
    slide.scrollTop = hit
      ? Math.max(0, hit.getBoundingClientRect().top + slide.scrollTop - at.top)
      : at.along * (slide.scrollHeight - slide.clientHeight)
    /*
     * The other half of the morph (`dayspring-entry-body` in Pages.css).
     *
     * A shared element is carried box to box, and these two boxes are not the
     * same shape: the editor's column has the dateline and its top padding
     * inside it, this body starts at its first word. Left alone, the two
     * snapshots ride the same group a hundred-odd pixels apart, and the handoff
     * is a double image for its whole length. The shift is that difference, and
     * the snapshots slide by it so the words lie on top of each other all the
     * way across.
     */
    const root = document.documentElement
    if (hit && root.dataset.entryHandoff === 'morph') {
      const inset = hit.getBoundingClientRect().top - body.getBoundingClientRect().top
      root.style.setProperty('--entry-handoff-shift', `${at.inset - inset}px`)
    }
  }, [arrived])

  /**
   * What the writer set apart on this page, verbatim, in the margin.
   *
   * Three sources, deduped on the flattened text because they overlap: a
   * highlighted sentence is often also the sentence a prayer was harvested
   * from. A marking goes in labelled with its kind — that label is the only
   * word in the margin the writer did not type, and it names one of six closed
   * kinds rather than describing anything.
   */
  const margin = useMemo(() => {
    const seen = new Set<string>()
    const out: { text: string; kind?: SpiritualItemType }[] = []
    const add = (raw: string, kind?: SpiritualItemType) => {
      const t = raw.replace(/\s+/g, ' ').trim()
      const key = flatten(t)
      if (!t || !key || seen.has(key)) return
      seen.add(key)
      out.push(kind ? { text: t, kind } : { text: t })
    }
    for (const m of loose) add(m.content, m.type)
    for (const p of passagesForEntry(entry)) add(p.text)
    return out
  }, [entry, loose])

  /*
   * On a pointer the whole page opens the editor — except while selecting text,
   * because reading and copying out of a page is the other thing you come here
   * to do and it must not be hijacked. On touch nothing here writes: see the
   * note on `touch` above.
   */
  const ritual = useMemo(() => ritualEntryShape(entry.body_markdown), [entry.body_markdown])
  const write = (e?: React.MouseEvent) => {
    const sel = window.getSelection()
    if (sel && !sel.isCollapsed) return
    // On a ritual page, the answer you clicked is the one you meant to change.
    const body = bodyRef.current
    const startAt =
      ritual.kind === 'ritual' && e && body
        ? ritualMovementAt(e.target as Element, body, ritual.contents.labels)
        : undefined
    if (startAt === undefined) onEdit(entry.id)
    else onEdit(entry.id, startAt)
  }

  /**
   * Which way the last turn went, so the arriving page can come from that side.
   *
   * A ref and not state: it is read during the render the entry change already
   * causes, and setting state here would render twice to say the same thing.
   */
  const cameFrom = useRef<'newer' | 'older' | null>(null)
  const turn = useCallback(
    (way: 'newer' | 'older') => {
      const to = way === 'older' ? older : newer
      if (!to) return
      cameFrom.current = way
      onTurn(to.id)
    },
    [newer, older, onTurn],
  )

  /**
   * Turning the page from a trackpad.
   *
   * **Touch is deliberately not here.** A horizontal swipe on a phone already
   * means something on this surface — `useSwipeToDismiss` backs out of the
   * reader — and one gesture cannot mean both "leave" and "next". The phone
   * turns pages with the chevrons in its bar; the leaves it would be swiping
   * between are not drawn there anyway.
   *
   * A trackpad's two-finger push arrives as `wheel` with `deltaX`, which is a
   * different event entirely and collides with nothing. It reuses `swipeTurn`'s
   * rule so the two input kinds cannot disagree about what counts as a turn.
   * The gesture is a stream of small deltas rather than one event, so they
   * accumulate and a 140ms pause ends it. Nothing here calls `preventDefault`,
   * so vertical scrolling is never touched.
   */
  const wheel = useRef<{ x: number; y: number; at: number }>({ x: 0, y: 0, at: 0 })
  const onWheel = (e: React.WheelEvent) => {
    if (touch) return
    const w = wheel.current
    if (e.timeStamp - w.at > 140) {
      w.x = 0
      w.y = 0
    }
    w.at = e.timeStamp
    w.x += e.deltaX
    w.y += e.deltaY
    const way = swipeTurn(-w.x, -w.y)
    if (!way) return
    w.x = 0
    w.y = 0
    turn(way)
  }

  /*
   * A right-click on the page is the page's menu, as it is on the wall.
   *
   * Two things keep the browser's own: a selection, because copying a sentence
   * out of a page is what you right-click for there, and a link, for the same
   * reason. The app blocks the native menu everywhere but the editor and
   * `[data-entry-row]` (see `useSuppressNativeContextMenu`), so the page carries
   * that attribute — without it those two cases would be a right-click that
   * does nothing at all. Touch never comes here: a long-press on a phone is how
   * text gets selected, and the page's menu has its own button in the bar.
   */
  const onContextMenu = (e: React.MouseEvent) => {
    if (touch || !onMenu) return
    const sel = window.getSelection()
    if (sel && !sel.isCollapsed) return
    if ((e.target as Element).closest('a[href]')) return
    e.preventDefault()
    onMenu(e.clientX, e.clientY)
  }

  const asButton = touch
    ? {}
    : {
        onClick: write,
        onKeyDown: (e: React.KeyboardEvent) => {
          if (e.key === 'Enter') write()
        },
        role: 'button',
        tabIndex: 0,
        'aria-label': `${formatDate(entry.created_at)} — open to write`,
      }

  /*
   * How far out of the way the page has been pulled, 0 to 1.
   *
   * The veil over the wall is drawn from this, so the archive fades up behind
   * the page at exactly the rate the page uncovers it. A back-swipe that
   * reveals nothing is a card being shoved around; one that shows you where you
   * are going is the thing every phone has trained a thumb to expect. 320px is
   * most of a phone's width — far enough that the veil is still doing something
   * at the point the gesture commits.
   */
  const out = back.out
  /*
   * ...and the same number on the view underneath, which is a sibling.
   *
   * On a phone the wall parallaxes as the page pushes in and comes back in
   * step with it on the way out — UINavigationController's geometry, which is
   * what says "this view is on top of that one" (see `--pg-out` on `.pg__body`
   * in Pages.css). A sibling cannot inherit a custom property, so it is written
   * on the parent directly: per frame of a drag, through the DOM, rather than
   * by re-rendering the whole Pages surface sixty times a second.
   */
  const layerRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    layerRef.current?.parentElement?.style.setProperty('--pg-out', String(out))
  }, [out])
  useLayoutEffect(() => {
    const host = layerRef.current?.parentElement
    return () => {
      host?.style.removeProperty('--pg-out')
    }
  }, [])

  return (
    <div
      ref={layerRef}
      className="pg-read1"
      data-arrive={arrived?.how}
      data-dragging={back.dragging ? 'true' : undefined}
      data-leaving={back.leaving ? 'true' : undefined}
      style={{ ['--pg-out']: out } as React.CSSProperties}
      {...back.handlers}
      onWheel={onWheel}
    >
      {/*
        The pages either side, as pages.

        Outside the sliding layer on purpose: a back-swipe moves the page you
        are reading, and the neighbours are not part of that movement — they are
        what the page is lying between.

        Never the full page: three markdown renders where there was one, on a
        three-thousand-page archive, is the cost that made the Journal tab slow.
        Excerpts are cheap and already cached upstream.
      */}
      {leaves && !touch && newer ? (
        <TurnEdge side="newer" entry={newer} match={match} first={firstLeaves} onTurn={() => turn('newer')} />
      ) : null}
      {leaves && !touch && older ? (
        <TurnEdge side="older" entry={older} match={match} first={firstLeaves} onTurn={() => turn('older')} />
      ) : null}
      {/*
        The page follows the finger while the back-swipe is being made, and
        snaps back or carries on off the screen on release. On the inner element
        rather than the container, because the container holds the veil, which
        must stay still while the page crosses it. On a phone the page's own
        push-in runs here too, with `backwards` fill only, so once it has played
        it never outranks the inline transform a drag writes.
      */}
      <div
        ref={slideRef}
        className="pg-read1__slide"
        style={back.dragX && !back.leaving ? { transform: `translateX(${back.dragX}px)` } : undefined}
      >
        {/*
          Inside the moving layer, and sticky to the top of it.

          Both halves matter. Inside, because a bar that stays put while the
          page slides out from under it says the page is a panel in somebody
          else's frame — and it is the bar that says "All entries", sitting
          still while you go to all entries. Sticky, because it is the way out
          and the way to the next page, and those must not scroll off the top of
          a page that runs for a thousand words.
        */}
        {bar}

        {/*
          Keyed on the entry, so stepping to the next page re-runs the article's
          entrance. Without the key React reuses the element and the words swap
          with no acknowledgement at all — which on a surface built for reading is
          the one place a beat is worth having.
        */}
        <article
          key={entry.id}
          className="pg-read1__page"
          /* Which side the page came in from. Turning to the OLDER page walks
             rightward along the wall, so the new page arrives from the right —
             the same direction the gesture that asked for it was going. */
          data-from={cameFrom.current ?? undefined}
          data-margin={marginUnder ? 'under' : undefined}
          data-entry-row
          onContextMenu={onContextMenu}
          {...asButton}
        >
          <header className="pg-read1__head">
            {/*
              The date alone.

              Hour, place and weather used to hang under it as a second line.
              They are the same class of fact as a marking's kind — the only
              things on the page nobody typed — and the rail is where those go.
              Under the date they also pushed the first sentence down by a line
              on every page that had them and not on the ones that didn't, which
              is the one thing the header's own note says must not happen.
            */}
            {onAround ? (
              <button
                type="button"
                className="pg-read1__date pg-read1__date--door"
                // The page itself opens the editor on a click and on Enter; this
                // is a different door, so neither may reach it.
                onClick={(e) => {
                  e.stopPropagation()
                  onAround()
                }}
                onKeyDown={(e) => e.stopPropagation()}
                aria-label={`The pages around ${formatDate(entry.created_at)}`}
              >
                <time className="pg-read1__date-text" dateTime={entry.created_at}>
                  {formatDateline(entry.created_at)}
                </time>
                <span className="pg-read1__date-hint" aria-hidden>
                  the pages around it
                </span>
              </button>
            ) : (
              <p className="pg-read1__date">
                <time className="pg-read1__date-text" dateTime={entry.created_at}>
                  {formatDateline(entry.created_at)}
                </time>
              </p>
            )}
          </header>

          <div ref={colsRef} className="pg-read1__cols">
            <div
              ref={bodyRef}
              className="pg-read1__body markdown-body"
              dangerouslySetInnerHTML={bodyHtml}
            />
            {margin.length > 0 || facts.length > 0 ? (
              <aside className="pg-read1__margin" aria-label="Beside this page">
                {margin.map((note, i) => (
                  <p className="pg-read1__note" key={i}>
                    {note.kind ? (
                      <span
                        className="pg-read1__kind"
                        style={{ ['--tone']: MARK_KIND[note.kind]?.tone } as React.CSSProperties}
                      >
                        <MarkGlyph kind={note.kind} className="pg-read1__kind-hand" />
                        {MARK_KIND[note.kind]?.label ?? note.kind}
                      </span>
                    ) : null}
                    {note.text}
                  </p>
                ))}

                {/*
                  The circumstances of the writing, last and set apart by a rule.

                  Last because everything above it is the writer's own words and
                  this is not — it is the room: the hour as a band, the place as
                  a neighbourhood, the weather as it was. A colophon goes at the
                  end of a book, not the front of it.

                  Set in the date's face rather than the notes', so nothing here
                  can be mistaken for something somebody wrote. Each fact on its
                  own line, and a page with none of them prints none of them —
                  never "location unknown".
                */}
                {facts.length > 0 ? (
                  <p className="pg-read1__facts">
                    {facts.map((fact) => (
                      <span className="pg-read1__fact" key={fact}>
                        {fact}
                      </span>
                    ))}
                  </p>
                ) : null}
              </aside>
            ) : null}
          </div>
          {ritual.kind === 'ritual' && onRitualThread ? (
            <button
              type="button"
              className="pg-read1__thread"
              onClick={(e) => {
                // The page itself is a button to write on; this is a way out of it.
                e.stopPropagation()
                onRitualThread(ritual.contents.name)
              }}
            >
              Every answer you have given {ritual.contents.name} →
            </button>
          ) : null}
        </article>
      </div>
      {look ? (
        <PhotoViewer
          photos={look.photos}
          index={look.index}
          onIndex={(index) => setLook((current) => (current ? { ...current, index } : current))}
          onClose={() => setLook(null)}
        />
      ) : null}
    </div>
  )
}

/**
 * One neighbour, showing through at the edge.
 *
 * Its date is printed rather than implied. "Newer" and "older" alone would
 * leave the reader to work out whether a filter is on and what they are
 * stepping through; a date is a fact they can check against the page they are
 * holding, and it costs one line.
 */
function TurnEdge({
  side,
  entry,
  match,
  first,
  onTurn,
}: {
  side: 'newer' | 'older'
  entry: Entry
  match: RegExp | null
  /** The first reader open this session: slide in from the edge, not fade. */
  first: boolean
  onTurn: () => void
}) {
  const excerpt = useMemo(() => pageExcerpt(entry, [], EDGE_LINES, match), [entry, match])
  return (
    <button
      type="button"
      className="pg-read1__edge"
      data-side={side}
      data-first={first ? 'true' : undefined}
      onClick={onTurn}
      aria-label={`Turn to the ${side} page, ${shortDate(entry.created_at)}`}
    >
      <span className="pg-read1__edge-leaf" aria-hidden>
        <span className="pg-read1__edge-when">
          <span className="pg-read1__edge-side">{side}</span>
          {shortDate(entry.created_at)}
        </span>
        {excerpt.lines.map((line, i) => (
          <span className="pg-read1__edge-line" key={i}>
            {line.text}
          </span>
        ))}
      </span>
    </button>
  )
}
