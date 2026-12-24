import { useSyncExternalStore } from 'react'
import { useSettings } from './useSettings'

/** Reactive media-query match. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mql = window.matchMedia(query)
      mql.addEventListener('change', cb)
      return () => mql.removeEventListener('change', cb)
    },
    () => window.matchMedia(query).matches,
    () => false, // SSR / no-window fallback
  )
}

/** True on phone-width viewports. Drives the single-column phone layout.
 *
 *  639px, matching every `max-width: 639px` in the CSS: change one and change
 *  all of them. The line sits between the iPhone Duo's two displays. Closed it
 *  is 466pt wide, a phone. Open it is 951pt, or 669pt turned upright, and both
 *  get the rail, so turning it never swaps the navigation. At the old 767px the
 *  upright one was a phone layout stretched to a tablet's width. iPad mini
 *  upright (744pt) lands on the same side as every other iPad. */
export function useIsMobile(): boolean {
  return useMediaQuery('(max-width: 639px)')
}

/**
 * The rail, but not room for a full top bar beside it: an iPhone Duo open and
 * upright (669pt), an iPad upright. What · how · when run past the edge here,
 * so a room keeps its name in the bar and folds the rest into its masthead, as
 * the phone does. 899px is where `.room-margin` stacks too. True on a phone.
 *
 * With the rail's labels out the bar has 7rem less, so it folds that much
 * sooner: an iPhone Duo opened wide (951pt) otherwise loses "Year" and "All".
 */
export function useBarFolds(): boolean {
  const { settings } = useSettings()
  const narrow = useMediaQuery('(max-width: 899px)')
  const narrowWithLabels = useMediaQuery('(max-width: 1059px)')
  return narrow || (settings.railLabels && narrowWithLabels)
}

/**
 * Narrower than any full-size iPad, so the rail stays icons. The labels are a
 * setting shared with the Mac, and opened out they would take over a quarter of
 * an upright iPhone Duo.
 */
export function useRailIconsOnly(): boolean {
  return useMediaQuery('(max-width: 799px)')
}

/**
 * An iPhone Duo opened wide: two facing pages with a fold between them.
 *
 * The app cannot ask WebKit about the hinge (viewport segments are still an
 * experimental flag), so this goes by shape. 951 x 669 sits between every
 * iPhone on its side, which is far shorter, and the narrowest full-size iPad
 * on its side (1024). In Split View the app has half the width and is a phone.
 */
export const FACING_PAGES_QUERY =
  '(pointer: coarse) and (orientation: landscape) and (min-width: 900px) and (max-width: 999px) and (min-height: 600px)'
export function useFacingPages(): boolean {
  return useMediaQuery(FACING_PAGES_QUERY)
}

/** An iPhone Duo open, held either way: wide as above, or upright (669 x 951, narrower than any iPad). */
export function useDuoOpen(): boolean {
  return useMediaQuery(
    `${FACING_PAGES_QUERY}, (pointer: coarse) and (orientation: portrait) and (min-width: 640px) and (max-width: 700px)`,
  )
}

/**
 * Touch-primary device — phone, or tablet without a fine pointer. With a Magic
 * Keyboard trackpad the pointer becomes fine, so iPad then behaves like desktop.
 */
export function useTouchPrimary(): boolean {
  const isMobile = useIsMobile()
  const coarsePointer = useMediaQuery('(pointer: coarse)')
  return isMobile || coarsePointer
}
