import type { ReactNode } from 'react'
import { Mark } from '@/components/Mark'
import { isTauri } from '@/lib/platform'
import { RailHint } from './RailHint'
import { YouMenu } from './YouMenu'
import { RAIL_EXPAND_KEY } from './railHints'
import { useSurfaceEmbers } from './surfaceEmbers'
import { useSurfaceUpdates } from './surfaceUpdates'
import {
  IconAltar,
  IconAscent,
  IconPages,
  IconMenu,
  IconNew,
  IconScripture,
} from './navIcons'

const NATIVE = isTauri()

interface RailProps {
  onNew: () => void
  pagesActive: boolean
  onPages: () => void
  lookBackActive: boolean
  onLookBack: () => void
  altarActive: boolean
  onAltar: () => void
  /** Altar is feature-flagged off until ready — hide its rail destination when false. */
  altarEnabled: boolean
  scriptureActive: boolean
  onScripture: () => void
  onLifeMap: () => void
  /** Open "practices you have walked" from the You menu. */
  onRitualThreads: () => void
  /** Hides that row until the archive holds a ritual. */
  hasWalkedARitual: boolean
  onOpenSettings: () => void
  userEmail: string
  /** The Concordance drawer is still flag-gated; the menu hides its row when off. */
  concordanceEnabled: boolean
  labelsExpanded: boolean
  /** Absent where there is no room for labels, and the toggle goes with it. */
  onToggleLabels?: (() => void) | undefined
  /** macOS traffic-light top clearance under Tauri's overlay title bar. */
  nativeTopInset?: string | undefined
}

/**
 * Slim glass spine — icon destinations with optional labels. Toggle at the
 * foot of the rail; preference persists in settings.
 */
export function Rail({
  onNew,
  pagesActive,
  onPages,
  lookBackActive,
  onLookBack,
  altarActive,
  onAltar,
  altarEnabled,
  scriptureActive,
  onScripture,
  onLifeMap,
  onRitualThreads,
  hasWalkedARitual,
  onOpenSettings,
  userEmail,
  concordanceEnabled,
  labelsExpanded,
  onToggleLabels,
  nativeTopInset,
}: RailProps) {
  // Wordmark beside the mark when labels are expanded; icon-only when collapsed.
  const showBrandLockup = labelsExpanded

  // Two layers light a Return destination's dot: the one-time discovery ember
  // (surfaceEmbers) and recurring "new since last visit" items (surfaceUpdates).
  const embers = useSurfaceEmbers()
  const updates = useSurfaceUpdates()
  const dot = {
    reflections: embers.reflections || updates.reflections.length > 0,
    scripture: embers.scripture || updates.scripture.length > 0,
    altar: embers.altar || updates.altar.length > 0,
  }

  const drag = NATIVE ? true : undefined

  return (
    <nav
      className="rail"
      data-labels={labelsExpanded ? 'true' : 'false'}
      style={nativeTopInset ? { paddingTop: nativeTopInset } : undefined}
      data-tauri-drag-region={drag}
    >
      <div className="rail__glow" aria-hidden data-tauri-drag-region={drag} />
      <div
        className={`rail__brand rail-btn rail-btn--brand${showBrandLockup ? ' rail__brand--lockup' : ''}`}
        aria-hidden={!labelsExpanded}
        data-tauri-drag-region={drag}
      >
        <span className="rail-btn__well" data-tauri-drag-region={drag}>
          <Mark size={20} className="rail__mark" />
        </span>
        {showBrandLockup ? <span className="rail-btn__label" data-tauri-drag-region={drag}>Dayspring</span> : null}
      </div>
      <div className="rail__nav" data-tauri-drag-region={drag}>
        <div className="rail__group" aria-label="Write" data-tauri-drag-region={drag}>
          <span className="rail__group-label" aria-hidden data-tauri-drag-region={drag}>
            Write
          </span>
          <RailButton
            label="New entry"
            shortcut="⌘1"
            onClick={onNew}
            icon={<IconNew />}
            labelsExpanded={labelsExpanded}
          />
        </div>
        <div className="rail__group" aria-label="Return" data-tauri-drag-region={drag}>
          <span className="rail__group-label" aria-hidden data-tauri-drag-region={drag}>
            Return
          </span>
          {/*
            Pages first, because it is the archive itself and the other three
            are readings OF it. It also keeps ⌘1 — the number the entries panel
            had — so fifteen years of muscle memory still lands on your pages.
          */}
          <RailButton
            label="Journal"
            subline="Your own, side by side"
            shortcut="⌘2"
            onClick={onPages}
            active={pagesActive}
            icon={<IconPages />}
            labelsExpanded={labelsExpanded}
          />
          <RailButton
            label="Ascent"
            subline="The climb through your seasons"
            shortcut="⌘3"
            onClick={onLookBack}
            active={lookBackActive}
            ember={dot.reflections}
            icon={<IconAscent />}
            labelsExpanded={labelsExpanded}
          />
          <RailButton
            label="Lamp"
            subline="The verses you return to"
            shortcut="⌘4"
            onClick={onScripture}
            active={scriptureActive}
            lamp
            ember={dot.scripture}
            icon={<IconScripture />}
            labelsExpanded={labelsExpanded}
          />
          {altarEnabled && (
            <RailButton
              label="Altar"
              subline="The prayers you return to"
              shortcut="⌘5"
              onClick={onAltar}
              active={altarActive}
              ember={dot.altar}
              icon={<IconAltar />}
              labelsExpanded={labelsExpanded}
            />
          )}
        </div>
      </div>
      <div className="rail__footer" data-tauri-drag-region={drag}>
        {/*
          The "you" menu replaces the Settings button and the Life Map slot that
          used to sit above it. Both were about the WRITER rather than about the
          archive, and the rail's Return group is for readings of the archive —
          which is why neither ever sat right here as a peer of Lamp and Altar.
          See YouMenu.tsx for the rest of the reasoning.
        */}
        <YouMenu
          userEmail={userEmail}
          onLifeMap={onLifeMap}
          onRitualThreads={onRitualThreads}
          hasWalkedARitual={hasWalkedARitual}
          onOpenSettings={onOpenSettings}
          concordanceEnabled={concordanceEnabled}
          labelsExpanded={labelsExpanded}
        />
        {onToggleLabels ? (
          <RailToggle labelsExpanded={labelsExpanded} onToggle={onToggleLabels} />
        ) : null}
      </div>
    </nav>
  )
}

interface RailButtonProps {
  label: string
  subline?: string | undefined
  /** Optional — a footer destination can be reached without a key. RailHint
   *  already renders nothing when it is absent. */
  shortcut?: string | undefined
  onClick: () => void
  icon: ReactNode
  active?: boolean
  /** Gold ember glow when active (Lamp). */
  lamp?: boolean | undefined
  /** One-time discovery ember — the surface holds something not yet seen. */
  ember?: boolean | undefined
  labelsExpanded: boolean
}

function RailButton({
  label,
  subline,
  shortcut,
  onClick,
  icon,
  active = false,
  lamp = false,
  ember = false,
  labelsExpanded,
}: RailButtonProps) {
  const button = (
    <button
      type="button"
      className="rail-btn"
      data-active={active ? 'true' : undefined}
      data-lamp={lamp && active ? 'true' : undefined}
      aria-label={label}
      aria-current={active ? 'page' : undefined}
      onClick={onClick}
    >
      <span className="rail-btn__well">
        {icon}
        {ember && !active ? <span className="rail-btn__ember" aria-hidden /> : null}
      </span>
      {labelsExpanded ? <span className="rail-btn__label">{label}</span> : null}
    </button>
  )

  if (labelsExpanded) return button

  return (
    <RailHint label={label} subline={subline} shortcut={shortcut} active>
      {button}
    </RailHint>
  )
}

function RailToggle({
  labelsExpanded,
  onToggle,
}: {
  labelsExpanded: boolean
  onToggle: () => void
}) {
  const hint = labelsExpanded ? 'Collapse sidebar' : 'Expand sidebar'

  const button = (
    <button
      type="button"
      className="rail-btn"
      onClick={onToggle}
      aria-pressed={labelsExpanded}
      aria-label={hint}
    >
      <span className="rail-btn__well">
        <IconMenu />
      </span>
      {labelsExpanded ? <span className="rail-btn__label">Collapse</span> : null}
    </button>
  )

  if (labelsExpanded) return button

  return (
    <RailHint label={hint} shortcut={RAIL_EXPAND_KEY} active>
      {button}
    </RailHint>
  )
}

