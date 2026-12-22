// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { journalProps } from '@/features/appstore/devices'
import { AdaptiveJournal } from './AdaptiveJournal'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** A `matchMedia` whose width can change under a mounted tree, as a fold does. */
function stubWidth(initial: number) {
  let width = initial
  const listeners = new Set<() => void>()
  window.matchMedia = ((query: string) => ({
    get matches() {
      const max = /max-width: (\d+)px/.exec(query)
      return max ? width <= Number(max[1]) : false
    },
    media: query,
    addEventListener: (_: string, cb: () => void) => listeners.add(cb),
    removeEventListener: (_: string, cb: () => void) => listeners.delete(cb),
  })) as unknown as typeof window.matchMedia
  return (next: number) => {
    width = next
    act(() => listeners.forEach((cb) => cb()))
  }
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('folding and unfolding', () => {
  it('keeps the page mounted, with what was typed and where the caret was', () => {
    const resize = stubWidth(466)
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    const page = createElement('textarea', { id: 'page', defaultValue: '' })
    act(() => root.render(createElement(AdaptiveJournal, journalProps(page))))

    const before = host.querySelector<HTMLTextAreaElement>('#page')!
    before.focus()
    before.value = 'half a sentence'
    before.setSelectionRange(4, 4)
    expect(host.querySelector('.mobile-bar')).not.toBeNull()

    for (const [width, wide] of [[951, true], [669, true], [466, false], [951, true]] as const) {
      resize(width)
      expect(host.querySelector('.rail') !== null, `rail at ${width}`).toBe(wide)
      expect(host.querySelector('.mobile-bar') !== null, `tabs at ${width}`).toBe(!wide)
      const now = host.querySelector<HTMLTextAreaElement>('#page')!
      expect(now, `same element at ${width}`).toBe(before)
      expect(document.activeElement).toBe(before)
      expect(now.value).toBe('half a sentence')
      expect(now.selectionStart).toBe(4)
    }
    act(() => root.unmount())
  })
})
