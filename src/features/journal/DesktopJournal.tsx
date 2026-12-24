import { isTauri, MAC_TRAFFIC_INSET } from '@/lib/platform'
import { useKeyboardRoom } from '@/hooks/useKeyboard'
import { useDuoOpen, useIsMobile, useMediaQuery, useRailIconsOnly } from '@/hooks/useMediaQuery'
import { Rail } from './Rail'
import { StatusCluster } from './StatusCluster'
import { WritingControls } from './WritingControls'
import { entryReturnLabel } from '@/lib/appHistory'
import { BackChevron } from '@/components/BackChevron'
import { JournalFrame, type JournalFrameParts } from './JournalFrame'
import type { JournalViewProps } from './journalViewProps'

// In the native macOS app the title bar is transparent (overlay style), so the
// traffic-light buttons float over our content. The rail owns the top-left now,
// so it carries the clearance; the top bar's extra height is `--frame-bar-top`.
const NATIVE = isTauri()

function formatBreadcrumb(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: 'long', day: 'numeric' })
}

/*
 * The door into the rituals no longer lives up here. A ritual is a shape for
 * the whole page, chosen before there is a page, so its door is now the shelf
 * at the foot of a blank page itself (`RitualShelf.tsx`) — the one place a
 * page is unmistakably blank.
 */

/**
 * Desktop: two columns — a slim navigation rail and the canvas. Entering focus
 * mode hides the rail and top bar so the canvas takes the whole screen.
 *
 * There used to be a third: a resizable Entries panel holding a list of 30px
 * rows. It is gone (D-025). Everything it did, Pages does at the far end of its
 * zoom — ~30 rows a screen, scannable by date, today's page marked, and a
 * double-click opens it to write. What the panel could never do is what makes
 * the trade worth it: lighting a subject DIMS the rest instead of throwing it
 * away, so you keep the shape of the years around what you were looking for.
 */
export function DesktopJournal(props: JournalViewProps) {
  return <JournalFrame parts={useWideFrame(props)}>{props.mainSlot}</JournalFrame>
}

/** The wide layout's rail, top bar and controls, for `JournalFrame` to place. */
export function useWideFrame(props: JournalViewProps): JournalFrameParts {
  const {
    entries, activeId, words, status, lastSavedAt, saveError,
    onNew, isNewEntry, onLookBack, onScripture, onAltar, altarEnabled, onLifeMap, onRitualThreads, hasWalkedARitual, onOpenSettings, onSync,
    settings, updateSettings, focus, onPages,
    reflectionsActive, altarActive, scriptureActive, pagesActive, lifeMapActive, bulkActive, bulkCount, rangeSelectActive,
    userEmail, concordanceEnabled,
    entryReturn, onReturnFromEntry,
  } = props
  const focused = focus.active
  // An iPad without a trackpad. Same test the touch chrome uses (global.css).
  const touch = useMediaQuery('(pointer: coarse)')
  const railIconsOnly = useRailIconsOnly()
  const duoOpen = useDuoOpen()
  // Both layouts' hooks run; only the one being drawn needs the room.
  const footRoom = useKeyboardRoom(touch && !useIsMobile())
  const activeEntry = entries.find((e) => e.id === activeId)
  const topbarLabel = bulkActive
    ? `${bulkCount} entries selected`
    : rangeSelectActive
      ? 'Selecting entries'
      : activeEntry
        ? formatBreadcrumb(activeEntry.created_at)
        : isNewEntry
          ? formatBreadcrumb(new Date().toISOString())
          : ''
  // A surface owns the canvas, so the journal's own chrome steps aside. Pages
  // is one of them now rather than a mode of a panel beside the canvas.
  const canvasTaken =
    reflectionsActive || altarActive || scriptureActive || pagesActive || lifeMapActive
  const journalChrome = !canvasTaken

  return {
    canvasTaken,
    footRoom: canvasTaken ? 0 : footRoom,
    rail: focused ? null : (
      <Rail
        onNew={onNew}
        pagesActive={pagesActive}
        onPages={onPages}
        lookBackActive={reflectionsActive}
        onLookBack={onLookBack}
        scriptureActive={scriptureActive}
        onScripture={onScripture}
        altarActive={altarActive}
        onAltar={onAltar}
        onLifeMap={onLifeMap}
        onRitualThreads={onRitualThreads}
        hasWalkedARitual={hasWalkedARitual}
        userEmail={userEmail}
        concordanceEnabled={concordanceEnabled}
        altarEnabled={altarEnabled}
        onOpenSettings={onOpenSettings}
        labelsExpanded={settings.railLabels && !railIconsOnly}
        onToggleLabels={railIconsOnly ? undefined : () => updateSettings({ railLabels: !settings.railLabels })}
        nativeTopInset={NATIVE ? MAC_TRAFFIC_INSET.railTop : undefined}
      />
    ),
    header: focused || !journalChrome ? null : (
      <header
        // In the frame Pages uses, so the way back from a page you are
        // writing sits exactly where the way back from a page you are
        // reading does (see `--frame-*` in global.css). The Mac clearance
        // comes from `--frame-bar-top` now, not an inline style.
        className="journal-topbar journal-topbar--frame"
        // No native title bar (overlay style), so the top bar doubles as the
        // window drag handle. Buttons/inputs inside lack the attribute, so
        // they stay clickable — Tauri only drags when the target itself has it.
        data-tauri-drag-region
      >
        <div className="journal-topbar__lead" data-tauri-drag-region>
          {entryReturn ? (
            <button
              type="button"
              className="journal-topbar__back"
              // Says where it goes — "Ascent · October 2026", not just "Ascent" —
              // and what else does the same thing.
              title={`Back to ${entryReturnLabel(entryReturn)} (Esc · ⌘[)`}
              onClick={() => onReturnFromEntry()}
            >
              <BackChevron />
              {entryReturnLabel(entryReturn)}
            </button>
          ) : null}
          <span className="journal-topbar__label">{topbarLabel}</span>
        </div>
        <div className="journal-topbar__actions">
          <StatusCluster
            status={status}
            lastSavedAt={lastSavedAt}
            saveError={saveError}
            onSync={onSync}
            persisted={!!activeId}
            leading={<span>{words} {words === 1 ? 'word' : 'words'}</span>}
          />
          <button className="nav-btn" onClick={focus.enter} title="Focus mode (⌘⏎)">
            Focus
          </button>
        </div>
      </header>
    ),
    /*
     * On an iPad the corner carries Focus, as it does on the phone. The top
     * bar's "Focus" reads as one more word in its status line, and the corner
     * is where a finger already finds the appearance toggle. A pointer keeps
     * the top bar and ⌘⏎.
     */
    // On an open iPhone Duo it sat on top of the room's own content, and
    // Settings has the same choice. The writing page keeps it.
    floating: canvasTaken && duoOpen ? null : (
      <WritingControls
        settings={settings}
        update={updateSettings}
        focus={focus}
        {...(touch && journalChrome ? { onEnterFocus: focus.enter } : {})}
      />
    ),
    padding: focused ? '0 1.5rem' : canvasTaken ? '0' : '4rem 1.5rem 2.5rem',
    writePadTop: focused ? '0px' : '4rem',
    writePadBottom: focused ? '0px' : '2.5rem',
  }
}
