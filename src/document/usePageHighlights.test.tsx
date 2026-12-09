// @vitest-environment jsdom
/**
 * What the page asks the relay to hear while it is open: every highlight marked from it, and every change to the ones
 * it draws, from a minute back; and that what it hears is read again, once for a burst.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import type { PageHighlight } from './pageHighlights'
import { usePageHighlights } from './usePageHighlights'

const OWNER = 'a'.repeat(64)
const PAGE = '11111111-1111-4111-8111-111111111111'
const ADDRESS = `30842:${OWNER}:${PAGE}`
const highlight = (d: string): PageHighlight => ({ address: `30852:${OWNER}:${d}`, title: d, word: 'decision', passages: [], author: OWNER, createdAt: 1, prevs: { title: 'e'.repeat(64), word: 'e'.repeat(64), deleted: 'e'.repeat(64) } })

/* The tab's one connection: each watch's filters and listener, in the order they were opened. */
const live = vi.hoisted(() => ({ watches: [] as { filters: Record<string, unknown>[]; listener: (event: { id: string }) => void; stopped: boolean }[] }))
vi.mock('../relay/client', () => ({
  relayClient: () => ({
    watch: (filters: Record<string, unknown>[], listener: (event: { id: string }) => void) => {
      const watch = { filters, listener, stopped: false }
      live.watches.push(watch)
      return { stop: () => void (watch.stopped = true) }
    },
  }),
}))
const reads = vi.hoisted(() => ({ answers: [] as PageHighlight[][], count: 0 }))
vi.mock('./pageHighlights', () => ({
  readPageHighlights: () => {
    reads.count += 1
    return Promise.resolve(reads.answers.shift() ?? [])
  },
}))

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  live.watches.length = 0
  reads.answers.length = 0
  reads.count = 0
})

const open = () => live.watches.filter((w) => !w.stopped)

describe('usePageHighlights', () => {
  it('hears highlights marked from the page and, once it draws some, their changes, from a minute back', async () => {
    reads.answers.push([highlight('h2'), highlight('h1')])
    const now = Math.floor(Date.now() / 1000)
    const hook = renderHook(() => usePageHighlights(ADDRESS))
    await waitFor(() => expect(hook.result.current).toHaveLength(2))
    expect(open()).toHaveLength(1)
    const [marked, changes] = open()[0].filters
    expect(marked).toMatchObject({ kinds: [30852], '#o': [PAGE] })
    expect(changes).toMatchObject({ kinds: [1851], '#O': ['h1', 'h2'] })
    expect(Math.abs((marked.since as number) - (now - 60))).toBeLessThanOrEqual(2)
    // The first watch, opened before any highlight was read, heard only the page's.
    expect(live.watches[0].stopped).toBe(true)
    expect(live.watches[0].filters).toHaveLength(1)
  })

  it('asks for at most 100 highlights in a filter', async () => {
    reads.answers.push(Array.from({ length: 150 }, (_, i) => highlight(`h${String(i).padStart(3, '0')}`)))
    const hook = renderHook(() => usePageHighlights(ADDRESS))
    await waitFor(() => expect(hook.result.current).toHaveLength(150))
    const changes = open()[0].filters.slice(1).map((f) => (f['#O'] as string[]).length)
    expect(changes).toEqual([100, 50])
  })

  it('reads again once for a burst of changes heard, and not for one it heard before', async () => {
    reads.answers.push([highlight('h1')], [highlight('h1'), highlight('h2')])
    const hook = renderHook(() => usePageHighlights(ADDRESS))
    await waitFor(() => expect(hook.result.current).toHaveLength(1))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const heard = open()[0].listener
    act(() => {
      heard({ id: 'e1' })
      heard({ id: 'e2' })
      heard({ id: 'e1' })
      vi.advanceTimersByTime(250)
    })
    vi.useRealTimers()
    await waitFor(() => expect(hook.result.current).toHaveLength(2))
    expect(reads.count).toBe(2)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    act(() => {
      open()[0].listener({ id: 'e1' })
      vi.advanceTimersByTime(250)
    })
    expect(reads.count).toBe(2)
  })
})
