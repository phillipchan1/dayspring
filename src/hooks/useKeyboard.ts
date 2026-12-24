import { useEffect, useState } from 'react'

/**
 * How much of the page's foot the keyboard covers.
 *
 * Measured from the layout viewport's own height, NOT `window.innerHeight`: when
 * iOS pans the page to show the caret, `innerHeight` shrinks by the pan, which
 * `offsetTop` already counts. Subtracting it twice sank the docked toolbar into
 * the keyboard.
 */
export function keyboardInset(layoutHeight: number, vv: { height: number; offsetTop: number }): number {
  return Math.max(0, layoutHeight - vv.height - vv.offsetTop)
}

/**
 * Height of the soft keyboard (plus any bottom browser chrome) in px, derived
 * from the visual viewport. Lets bottom-docked UI sit directly above the
 * keyboard instead of behind it. Returns 0 on desktop / when idle.
 */
export function useKeyboardInset(enabled = true): number {
  const [inset, setInset] = useState(0)
  useEffect(() => {
    if (!enabled) {
      setInset(0)
      return
    }
    const vv = window.visualViewport
    if (!vv) return
    const update = () => {
      setInset(keyboardInset(document.documentElement.clientHeight, vv))
    }
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
    }
  }, [enabled])
  return inset
}

/**
 * True when the soft keyboard is (almost certainly) open. The 120px floor
 * filters out URL-bar collapse and small chrome shifts — real keyboards are
 * ~250px+. Drives the contextual bottom bar (commands while typing, nav while
 * idle), mirroring how Notes/Bear/iA Writer let the keyboard "cover" the tab bar.
 */
export function useKeyboardOpen(enabled = true): boolean {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const vv = enabled ? window.visualViewport : null
    if (!vv) {
      setOpen(false)
      return
    }
    // Height only. A panned page moves what the keyboard covers, not whether it
    // is there: counting the pan hid the command bar under an open keyboard.
    const update = () => setOpen(document.documentElement.clientHeight - vv.height > 120)
    update()
    vv.addEventListener('resize', update)
    return () => vv.removeEventListener('resize', update)
  }, [enabled])
  return open
}

/**
 * For a layout that stays full height under the keyboard: how much of its foot
 * is taken, by the keyboard and the command bar docked on it. Pad by this and
 * the writing column ends where the visible page does, so its own scroller
 * keeps the caret in view. 0 when the keyboard is down.
 *
 * iOS also pans the whole page as the keyboard rises if the tap landed low,
 * though the page is meant to be pinned (global.css). Once the column has
 * shrunk there is nothing left to pan for, so while the editor has focus it is
 * put back.
 */
export function useKeyboardRoom(enabled: boolean): number {
  const [room, setRoom] = useState(0)
  useEffect(() => {
    const vv = enabled ? window.visualViewport : null
    if (!vv) {
      setRoom(0)
      return
    }
    let frame = 0
    // A frame later: the docked bar mounts in answer to this same event.
    const update = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const keyboard = document.documentElement.clientHeight - vv.height
        if (keyboard <= 120) {
          setRoom(0)
          return
        }
        const bar = document.querySelector<HTMLElement>('.command-toolbar__dock')?.offsetHeight ?? 0
        setRoom(Math.round(keyboard) + bar)
        if (window.scrollY > 0 && document.activeElement?.closest('.cm-editor')) {
          frame = requestAnimationFrame(() => window.scrollTo(0, 0))
        }
      })
    }
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => {
      cancelAnimationFrame(frame)
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
    }
  }, [enabled])
  return room
}
