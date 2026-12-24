import { useIsMobile } from '@/hooks/useMediaQuery'
import { useWideFrame } from './DesktopJournal'
import { JournalFrame } from './JournalFrame'
import type { JournalViewProps } from './journalViewProps'
import { usePhoneFrame } from './MobileJournal'

/**
 * The journal at whatever size it is right now.
 *
 * Both layouts' hooks always run and one of them is drawn, so changing size
 * (a fold, a rotation, Split View, a dragged window) swaps what is around the
 * page and leaves the page mounted. Choosing between two components here
 * instead would undo that; see JournalFrame.
 */
export function AdaptiveJournal(props: JournalViewProps) {
  const phone = useIsMobile()
  const phoneFrame = usePhoneFrame(props, phone)
  const wideFrame = useWideFrame(props)
  return <JournalFrame parts={phone ? phoneFrame : wideFrame}>{props.mainSlot}</JournalFrame>
}
