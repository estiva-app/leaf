import type { ForeignObject } from '@estiva-app/interop'
import { KIND, type SignedEvent } from '@estiva-app/protocol'
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WorkspaceFolder } from '../folders/useWorkspace'

/*
  Home opened while the network drops for a moment (Sentry LEAF-H, c8260d1f): on production, 5 Dec, Home stayed on
  "Reload to try again" once the network was back, and when the teams' reads had failed it said "No documents yet."
*/
const ME = 'a'.repeat(64)
const relay = vi.hoisted(() => ({ dropping: false, asked: 0 }))
const plan = vi.hoisted(() => ({ events: [] as SignedEvent[] }))

vi.mock('../relay/bridge', () => ({
  viewerPubkey: () => 'a'.repeat(64),
  query: async () => {
    relay.asked += 1
    if (relay.dropping) throw new TypeError('Failed to fetch')
    return plan.events
  },
}))
vi.mock('../relay/fileReads', () => ({ isFileKind: () => false, times: async () => [] }))
vi.mock('../document/save', async (original) => ({
  ...(await original<typeof import('../document/save')>()),
  nameOf: async () => 'QA One',
  onSaved: () => () => {},
  readFileRows: async () => ({}),
}))

const { useRecent } = await import('./useRecent')

const page = {
  kind: KIND.DOCUMENT,
  address: `${KIND.DOCUMENT}:${ME}:hive-plan`,
  naddr: 'naddr1hiveplan',
  eventId: 'e'.repeat(64),
  ref: `${KIND.DOCUMENT}:${ME}:hive-plan`,
  slots: { title: { value: 'Hive plan' } },
} as unknown as ForeignObject
const planRoot: SignedEvent = { id: 'e'.repeat(64), kind: KIND.DOCUMENT, pubkey: ME, created_at: 1_700_000_000, tags: [['d', 'hive-plan']], content: '', sig: '' }

const apiary = (state: Partial<WorkspaceFolder>): WorkspaceFolder => ({
  folder: { id: 'apiary', name: 'Apiary', hasState: true },
  contents: null,
  ...state,
})
const read = apiary({ contents: { id: 'apiary', hasState: true, files: [page], source: 'state' } as WorkspaceFolder['contents'] })
const titles = (recent: ReturnType<typeof useRecent>) => (Array.isArray(recent) ? recent.map((r) => r.title) : recent)

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  relay.dropping = false
  relay.asked = 0
  plan.events = [planRoot]
})
afterEach(() => vi.useRealTimers())

describe('Home opened while the network drops (c8260d1f)', () => {
  it('its read dropped on the way says it is trying again, and lists the pages once the network is back, with no reload', async () => {
    relay.dropping = true
    const folders = [read]
    const view = renderHook(() => useRecent(folders, true))
    await waitFor(() => expect(view.result.current).toBe('retrying'))
    relay.dropping = false
    await act(() => vi.advanceTimersByTimeAsync(5_000))
    await waitFor(() => expect(titles(view.result.current)).toEqual(['Hive plan']))
    view.unmount()
  })

  it('every team dropped on the way is never "No documents yet.": Home says it is trying again', async () => {
    const folders = [apiary({ failed: true, retrying: true })]
    const view = renderHook(() => useRecent(folders, true))
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(view.result.current).toBe('retrying')
    view.unmount()
  })

  it('every team refused is never "No documents yet." either: Home says the pages could not be read', async () => {
    const folders = [apiary({ failed: true })]
    const view = renderHook(() => useRecent(folders, true))
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(view.result.current).toBe('failed')
    view.unmount()
  })

  it('a team still unread beside one read with no pages is never "No documents yet." either', async () => {
    plan.events = []
    const empty = apiary({ contents: { id: 'apiary', hasState: true, files: [], source: 'state' } as WorkspaceFolder['contents'] })
    const orchard: WorkspaceFolder = { folder: { id: 'orchard', name: 'Orchard', hasState: true }, contents: null, failed: true, retrying: true }
    const folders = [empty, orchard]
    const view = renderHook(() => useRecent(folders, true))
    await act(() => vi.advanceTimersByTimeAsync(0))
    await waitFor(() => expect(view.result.current).toBe('retrying'))
    view.unmount()
  })

  it('when the last team arrives, Home waits for its pages rather than saying "No documents yet." from before', async () => {
    const view = renderHook(({ folders }) => useRecent(folders, true), { initialProps: { folders: [apiary({ failed: true, retrying: true })] } })
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(view.result.current).toBe('retrying')
    view.rerender({ folders: [read] })
    expect(view.result.current).not.toEqual([])
    await waitFor(() => expect(titles(view.result.current)).toEqual(['Hive plan']))
    view.unmount()
  })

  it('a team you were removed from leaves Home at once, even when the next read drops on the way', async () => {
    const map = { ...page, address: `${KIND.DOCUMENT}:${ME}:orchard-map`, naddr: 'naddr1orchardmap', eventId: 'f'.repeat(64), ref: `${KIND.DOCUMENT}:${ME}:orchard-map`, slots: { title: { value: 'Orchard map' } } } as unknown as ForeignObject
    plan.events = [planRoot, { ...planRoot, id: 'f'.repeat(64), created_at: 1_700_000_100, tags: [['d', 'orchard-map']] }]
    const orchard = (state: Partial<WorkspaceFolder>): WorkspaceFolder => ({ folder: { id: 'orchard', name: 'Orchard', hasState: true }, contents: null, ...state })
    const both = [read, orchard({ contents: { id: 'orchard', hasState: true, files: [map], source: 'state' } as WorkspaceFolder['contents'] })]
    const view = renderHook(({ folders }) => useRecent(folders, true), { initialProps: { folders: both } })
    await waitFor(() => expect(titles(view.result.current)).toEqual(['Orchard map', 'Hive plan']))
    // The orchard refuses you now; Home's read of what is left drops on the way.
    relay.dropping = true
    view.rerender({ folders: [read, orchard({ failed: true })] })
    await act(() => vi.advanceTimersByTimeAsync(0))
    await waitFor(() => expect(view.result.current).toBe('retrying'))
    relay.dropping = false
    await act(() => vi.advanceTimersByTimeAsync(5_000))
    await waitFor(() => expect(titles(view.result.current)).toEqual(['Hive plan']))
    view.unmount()
  })

  it('once Home is closed, a dropped read is not asked again', async () => {
    relay.dropping = true
    const folders = [read]
    const view = renderHook(() => useRecent(folders, true))
    await waitFor(() => expect(view.result.current).toBe('retrying'))
    const asked = relay.asked
    view.unmount()
    await act(() => vi.advanceTimersByTimeAsync(120_000))
    // Gone from the screen, Home asks nothing more.
    expect(relay.asked).toBe(asked)
  })
})
