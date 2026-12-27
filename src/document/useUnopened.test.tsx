// @vitest-environment jsdom
/**
 * An agent's highlights on a page are new to a reader until they open them (§11.1, HIGH-4): judged from the reader's
 * merged read state, never on a read that could not see every slot, and opening one marks its file read.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { PageHighlight } from './pageHighlights'

const state = vi.hoisted(() => ({ merged: null as Record<string, number> | null, held: null as Record<string, number> | null, relay: undefined as Promise<void> | undefined, copy: undefined as Promise<void> | undefined, marked: [] as (string | undefined)[][] }))
vi.mock('../relay/readState', () => ({
  readMarkers: async () => {
    await state.relay
    return state.merged
  },
  readMarkersHeld: async () => {
    await state.copy
    return state.held
  },
  markRead: (contexts: (string | undefined)[]) => void state.marked.push(contexts),
}))
import { useUnopened } from './useUnopened'

const AGENT = 'a'.repeat(64)
const PERSON = 'b'.repeat(64)
const PIN = 'c'.repeat(64)
const mark = (n: number, author: string, createdAt: number): PageHighlight => ({
  address: `30852:${author}:0000000${n}-0000-4000-8000-000000000000`,
  title: `mark ${n}`,
  word: 'decision',
  passages: [],
  author,
  createdAt,
  prevs: { title: PIN, word: PIN, deleted: PIN },
})
const isAgent = (pubkey: string) => pubkey === AGENT

beforeEach(() => {
  state.merged = {}
  state.held = null
  state.relay = undefined
  state.copy = undefined
  state.marked = []
})

describe('useUnopened', () => {
  it('holds an agent’s mark the reader has not opened, and not one they opened since it was made, nor a person’s', async () => {
    const fresh = mark(1, AGENT, 2_000)
    const seen = mark(2, AGENT, 1_000)
    const theirs = mark(3, PERSON, 2_000)
    state.merged = { [seen.address]: 1_500 }
    const { result } = renderHook(() => useUnopened([fresh, seen, theirs], isAgent))
    await waitFor(() => expect([...result.current.unopened]).toEqual([fresh.address]))
  })

  it('draws nothing as new when the read state could not be read whole', async () => {
    state.merged = null
    const { result } = renderHook(() => useUnopened([mark(1, AGENT, 2_000)], isAgent))
    await act(async () => {})
    expect(result.current.unopened.size).toBe(0)
  })

  it('is judged from what this device keeps until the relay answers, and by the relay from then on', async () => {
    let answer!: () => void
    state.relay = new Promise((resolve) => (answer = resolve))
    const fresh = mark(1, AGENT, 2_000)
    const elsewhere = mark(2, AGENT, 2_000)
    state.held = {}
    state.merged = { [elsewhere.address]: 3_000 }
    const { result } = renderHook(() => useUnopened([fresh, elsewhere], isAgent))
    await waitFor(() => expect([...result.current.unopened]).toEqual([fresh.address, elsewhere.address]))
    answer()
    await waitFor(() => expect([...result.current.unopened]).toEqual([fresh.address]))
  })

  it('stays as the relay said when what this device keeps is read after it', async () => {
    let read!: () => void
    state.copy = new Promise((resolve) => (read = resolve))
    const fresh = mark(1, AGENT, 2_000)
    const elsewhere = mark(2, AGENT, 2_000)
    state.held = {}
    state.merged = { [elsewhere.address]: 3_000 }
    const { result } = renderHook(() => useUnopened([fresh, elsewhere], isAgent))
    await waitFor(() => expect([...result.current.unopened]).toEqual([fresh.address]))
    await act(async () => read())
    expect([...result.current.unopened]).toEqual([fresh.address])
  })

  it('opening one marks its file read and draws it as opened at once', async () => {
    const fresh = mark(1, AGENT, 2_000)
    const { result } = renderHook(() => useUnopened([fresh], isAgent))
    await waitFor(() => expect(result.current.unopened.has(fresh.address)).toBe(true))
    act(() => result.current.opened(fresh.address))
    expect(result.current.unopened.has(fresh.address)).toBe(false)
    expect(state.marked).toEqual([[fresh.address]])
  })
})
