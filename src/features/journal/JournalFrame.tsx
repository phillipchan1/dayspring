import type { HTMLAttributes, ReactNode, Ref } from 'react'

/** What a layout puts around the page. The page itself is not one of them. */
export interface JournalFrameParts {
  /** Attributes for the shell: its height, the back-swipe's handlers. */
  shell?: HTMLAttributes<HTMLDivElement> & Record<`data-${string}`, string | undefined>
  /** Beside the page: the rail. */
  rail?: ReactNode
  /** Above the page. */
  header?: ReactNode
  /** Below the page: the tab bar. */
  foot?: ReactNode
  /** Floating over it: the writing controls. */
  floating?: ReactNode
  /** A surface has the canvas, so the journal's own light steps aside. */
  canvasTaken: boolean
  contentRef?: Ref<HTMLDivElement>
  /** Padding around the page, and the same room handed to the writing column. */
  padding: string
  writePadTop: string
  writePadBottom: string
  /** Kept clear at the foot of the page, for a keyboard lying over it. */
  footRoom?: number
}

/**
 * The one tree both layouts are drawn in.
 *
 * The phone and wide layouts used to be two components, each with the page
 * nested somewhere different, so crossing the breakpoint unmounted the editor
 * and built another: caret, undo, scroll and the keyboard all gone. That was
 * rare when only a dragged window could do it. Opening an iPhone Duo does it
 * every time, usually mid-sentence.
 *
 * So the page has one address. Every part around it is a slot that may be
 * empty but never moves: React matches these by position, and `<main>` and the
 * content box must be the same elements, at the same depth, in both layouts.
 * `JournalFrame.test.ts` folds and unfolds it and checks.
 */
export function JournalFrame({ parts, children }: { parts: JournalFrameParts; children: ReactNode }) {
  const { shell, rail, header, foot, floating, canvasTaken, contentRef, padding, writePadTop, writePadBottom, footRoom = 0 } = parts
  return (
    <div className="app-shell" {...shell}>
      {rail}
      <main style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, paddingBottom: footRoom }}>
        {header}
        <div
          className={`journal-canvas${canvasTaken ? ' journal-canvas--reflections' : ''}`}
          style={{ flex: 1, minHeight: 0 }}
        >
          {!canvasTaken && (
            <>
              <div className="journal-horizon" aria-hidden />
              <div className="journal-glow" aria-hidden />
            </>
          )}
          <div
            ref={contentRef}
            className="journal-canvas__content"
            style={{
              padding,
              overflow: 'hidden',
              // The same breathing room, handed to the writing column, which
              // puts it inside its scroller instead (global.css).
              ['--write-pad-top' as string]: writePadTop,
              ['--write-pad-bottom' as string]: writePadBottom,
            }}
          >
            {children}
          </div>
        </div>
        {foot}
      </main>
      {floating}
    </div>
  )
}
