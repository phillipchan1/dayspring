// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FACING_PAGES_QUERY } from '@/hooks/useMediaQuery'
import { DEFAULT_SETTINGS } from '@/lib/settings'
import type { Entry } from '@/lib/types'
import { PagesView } from './PagesView'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** An iPhone Duo: `open` is the wide inner screen, otherwise the folded phone. */
let open = true
const listeners = new Set<() => void>()
const fold = (next: boolean) => {
  open = next
  act(() => listeners.forEach((cb) => cb()))
}

const page = (id: string, day: string, body: string) =>
  ({ id, created_at: `${day}T08:00:00Z`, updated_at: `${day}T08:00:00Z`, body_markdown: body }) as Entry
const ENTRIES = [
  page('blank', '2026-03-04', ' '),
  page('new', '2026-03-03', 'The newest words'),
  page('old', '2026-03-01', 'The older words'),
]

let host: HTMLDivElement
let root: Root
const onSpread = vi.fn()
const onOpenEntry = vi.fn()

function show(spreadId: string | null) {
  const props = {
    entries: ENTRIES,
    marks: [],
    ready: true,
    activeId: null,
    subjectKey: null,
    onSubject: () => {},
    asked: null,
    onClearAsked: () => {},
    spreadId,
    onSpread,
    onOpenEntry,
    onNew: () => {},
    onEntryMenuAction: () => {},
    onDeleteEntries: () => {},
    settings: DEFAULT_SETTINGS,
    updateSettings: () => {},
  } as unknown as Parameters<typeof PagesView>[0]
  act(() => root.render(createElement(PagesView, props)))
}
const reader = () => host.querySelector('.pg-read1')
const button = (name: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === name || b.getAttribute('aria-label') === name)

beforeEach(() => {
  open = true
  listeners.clear()
  onSpread.mockClear()
  onOpenEntry.mockClear()
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  window.matchMedia = ((query: string) => ({
    get matches() {
      if (query === FACING_PAGES_QUERY) return open
      if (query.includes('639px')) return !open
      return query === '(pointer: coarse)'
    },
    media: query,
    addEventListener: (_: string, cb: () => void) => listeners.add(cb),
    removeEventListener: (_: string, cb: () => void) => listeners.delete(cb),
  })) as unknown as typeof window.matchMedia
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

describe('Pages on an iPhone Duo opened wide', () => {
  it('has the newest written page lying open beside the wall, without a visit', () => {
    show(null)
    expect(reader()?.textContent).toContain('The newest words')
    expect(host.querySelector('.pg__head-tools')).not.toBeNull()
    expect(onSpread).not.toHaveBeenCalled()
  })

  it('writes on the page that is lying open', () => {
    show(null)
    act(() => button('Write')!.click())
    expect(onOpenEntry.mock.calls[0]?.[0]).toBe('new')
  })

  it('keeps the wall and its tools beside a page that was chosen', () => {
    show('old')
    expect(reader()?.textContent).toContain('The older words')
    expect(host.querySelector('.pg__head-tools')).not.toBeNull()
    expect(host.querySelector('.pg')?.getAttribute('data-reading-page')).toBeNull()
    expect(host.querySelector('.pg__back')).toBeNull()
  })

  it('folds shut to the list when nothing was chosen, and to the page when one was', () => {
    show(null)
    fold(false)
    expect(reader()).toBeNull()
    fold(true)
    expect(reader()).not.toBeNull()
    show('old')
    fold(false)
    expect(reader()?.textContent).toContain('The older words')
    expect(host.querySelector('.pg__back')).not.toBeNull()
  })
})
