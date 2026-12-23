import { withAddedApps } from '../test/addedApps'
import { KIND_FOLDER_STATE } from '@estiva-app/interop'
import type { SignedEvent } from '@estiva-app/protocol'
import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

/*
  The tree's load against a relay that answers like production's (probed 26 Oct): each filter in full, so an event two
  filters match is sent twice. Before APP-2 the listing and every Folder's read each asked for every change, and a
  Weekly Plans load read 79 MB for 36.9 MB of changes.
*/

type Filter = Record<string, unknown>

/*
  `failing` refuses every read it matches, as the protocol's client fails one: `busy`, a `RelayBusyError` once its
  quiet retries are spent; `refused`, any other error (a 403 after this person was removed from the Folder);
  `dropped`, the browser's own error for a request the network dropped (Sentry LEAF-H); `silent-signer`, the signer on
  the device did not answer, so the relay was never asked (PEEKS-26).
*/
type Failing = { as: 'busy' | 'refused' | 'dropped' | 'silent-signer'; when: (filters: Filter[]) => boolean }
const relay = vi.hoisted(() => ({ events: [] as SignedEvent[], sent: [] as SignedEvent[], failing: null as Failing | null }))

const matches = (f: Filter, e: SignedEvent) => {
  if (Array.isArray(f.kinds) && !f.kinds.includes(e.kind)) return false
  if (Array.isArray(f.authors) && !f.authors.includes(e.pubkey)) return false
  if (Array.isArray(f.ids) && !f.ids.includes(e.id)) return false
  if (typeof f.since === 'number' && e.created_at < f.since) return false
  if (typeof f.until === 'number' && e.created_at > f.until) return false
  for (const [key, want] of Object.entries(f)) {
    if (!key.startsWith('#')) continue
    const held = e.tags.filter((t) => t[0] === key.slice(1)).map((t) => t[1])
    if (!(want as string[]).some((v) => held.includes(v))) return false
  }
  return true
}

vi.mock('../relay/bridge', () => ({
  viewerPubkey: () => 'a'.repeat(64),
  publish: async () => ({ ok: true }),
  query: async (filters: Filter[]) => {
    if (relay.failing?.when(filters)) {
      if (relay.failing.as === 'refused') throw new Error('403 restricted: not a member of this group')
      if (relay.failing.as === 'silent-signer') throw Object.assign(new Error('Estiva ID did not answer. Try again.'), { name: 'SignerNoAnswer' })
      if (relay.failing.as === 'dropped') throw new TypeError('Failed to fetch')
      const { RelayBusyError } = await import('@estiva-app/protocol')
      throw new RelayBusyError(503)
    }
    const out = filters.flatMap((f) =>
      relay.events
        .filter((e) => matches(f, e))
        .sort((a, b) => b.created_at - a.created_at)
        .slice(0, typeof f.limit === 'number' ? f.limit : Infinity),
    )
    relay.sent.push(...out)
    return out
  },
}))

const { useWorkspace } = await import('./useWorkspace')
const { groupsOf } = await import('./tree')
type Expansion = import('./tree').Expansion

const KEEPER = 'a'.repeat(64)
const RELAY = 'f'.repeat(64)
const APIARY = '7b32200c-e4c0-4216-b79a-8490fc05e0bd'
const ORCHARD = '05bebd5b-b699-4bd4-af50-f5377df0fd67'
const HIVE = 30871

let seq = 0
const event = (partial: Partial<SignedEvent> & Pick<SignedEvent, 'kind'>): SignedEvent => ({
  id: String(++seq).padStart(64, '0'),
  sig: '',
  pubkey: KEEPER,
  created_at: 1_700_000_000 + seq,
  tags: [],
  content: '',
  ...partial,
})

const hiveLog = event({
  kind: 31990,
  tags: [['d', 'hive-log'], ['k', String(HIVE)]],
  content: JSON.stringify({
    name: 'Hive log',
    records: {
      changeKind: 1851,
      targetTag: 'a',
      fieldTag: 'field',
      valueTag: 'value',
      order: ['ts', 'created_at', 'id'],
      rule: 'last-write-wins-per-field',
    },
    projections: { [HIVE]: { widget: 'card', slots: { title: { tag: 'title' }, status: { fold: 'status' } } } },
  }),
})
const addressOf = (e: SignedEvent) => `${e.kind}:${e.pubkey}:${e.tags.find((t) => t[0] === 'd')![1]}`
const channelOf = (id: string, name: string) => event({ kind: 39000, pubkey: RELAY, tags: [['d', id], ['name', name]] })
const stateOf = (id: string, name: string, files: SignedEvent[]) =>
  event({ kind: KIND_FOLDER_STATE, pubkey: RELAY, tags: [['d', id], ['name', name], ...files.map((f) => ['a', addressOf(f)])] })
const hive = (d: string, folder: string) => event({ kind: HIVE, tags: [['d', d], ['title', `${d} hive`], ['h', folder]] })
const change = (file: SignedEvent, field: string, value: string, folder: string) =>
  event({ kind: 1851, tags: [['a', addressOf(file)], ['field', field], ['value', value], ['h', folder]] })

const north = hive('north', APIARY)
const south = hive('south', APIARY)
const pear = hive('pear', ORCHARD)
const changes = [
  change(north, 'status', 'queen seen', APIARY),
  change(north, 'status', 'swarming', APIARY),
  change(south, 'status', 'quiet', APIARY),
  change(pear, 'status', 'in bloom', ORCHARD),
]
const world = () => [
  ...withAddedApps([hiveLog]),
  channelOf(APIARY, 'Apiary'),
  channelOf(ORCHARD, 'Orchard'),
  stateOf(APIARY, 'Apiary', [north, south]),
  stateOf(ORCHARD, 'Orchard', [pear]),
  north,
  south,
  pear,
  ...changes,
]

const timesSent = (e: SignedEvent) => relay.sent.filter((s) => s.id === e.id).length
const statusOf = (workspace: ReturnType<typeof useWorkspace>, folder: string, ref: string) =>
  workspace.folders
    ?.find((f) => f.folder.id === folder)
    ?.contents?.files.find((file) => file.ref === ref)
    ?.slots.status?.value

async function loaded() {
  const view = renderHook(() => useWorkspace())
  // A whole load runs every interop read; the default 1 s is short for it when the suite runs in parallel.
  await waitFor(() => expect(view.result.current.folders?.every((f) => f.contents)).toBe(true), { timeout: 4000 })
  return view
}

describe('the tree reads each change once per load', () => {
  it('the listing and every Folder’s contents get each change from the relay once between them', async () => {
    relay.events = world()
    relay.sent = []
    const { result } = await loaded()
    expect(changes.map(timesSent)).toEqual(changes.map(() => 1))
    expect(statusOf(result.current, APIARY, addressOf(north))).toBe('swarming')
    expect(statusOf(result.current, ORCHARD, addressOf(pear))).toBe('in bloom')
  })

  it('a reload reads afresh: a change made since the last load shows', async () => {
    relay.events = world()
    relay.sent = []
    const { result } = await loaded()
    relay.events.push(change(north, 'status', 'requeened', APIARY))
    await act(() => result.current.reload())
    expect(statusOf(result.current, APIARY, addressOf(north))).toBe('requeened')
  })
})

const always = () => true
// A read about the Apiary alone: its contents, never the listing, which names every Folder.
const apiaryOnly = (filters: Filter[]) => {
  const named = JSON.stringify(filters)
  return named.includes(APIARY) && !named.includes(ORCHARD)
}
const none: Expansion = { children: {}, opened: new Set(), setOpen: () => {}, setFolderOpen: () => {} }
const apiaryOf = (workspace: ReturnType<typeof useWorkspace>) => workspace.folders?.find((f) => f.folder.id === APIARY)

async function failingWhile<T>(failing: Failing, run: () => Promise<T>) {
  relay.failing = failing
  try {
    await act(run)
  } finally {
    relay.failing = null
  }
}

describe('a busy relay (APP-9)', () => {
  it('a Folder read again while the relay stays busy keeps the files it showed', async () => {
    relay.events = world()
    const { result } = await loaded()
    await failingWhile({ as: 'busy', when: always }, () => result.current.reloadFolder(APIARY))
    expect(statusOf(result.current, APIARY, addressOf(north))).toBe('swarming')
  })

  it('a Folder never read, whose read stays busy, says it could not be read', async () => {
    relay.events = world()
    relay.failing = { as: 'busy', when: apiaryOnly }
    try {
      const view = renderHook(() => useWorkspace())
      await waitFor(() => expect(apiaryOf(view.result.current)?.failed).toBe(true), { timeout: 4000 })
      const apiary = groupsOf(view.result.current.folders, none)!.find((g) => g.id === APIARY)!
      // A busy relay answers later: the Folder is read again on its own (c8260d1f).
      expect(apiary.message).toBe('This could not be read. Trying again.')
      view.unmount()
    } finally {
      relay.failing = null
    }
  })

  it('Reload while the relay stays busy keeps the tree drawn', async () => {
    relay.events = world()
    const { result } = await loaded()
    await failingWhile({ as: 'busy', when: always }, () => result.current.reload())
    expect(result.current.failed).toBe(false)
    expect(statusOf(result.current, APIARY, addressOf(north))).toBe('swarming')
  })

  it('a Folder read again and refused, not busy, drops the files it showed: someone removed loses them at once', async () => {
    relay.events = world()
    const { result } = await loaded()
    await failingWhile({ as: 'refused', when: always }, () => result.current.reloadFolder(APIARY))
    expect(apiaryOf(result.current)).toMatchObject({ contents: null, failed: true })
    expect(groupsOf(result.current.folders, none)!.find((g) => g.id === APIARY)!.message).toBe('This could not be read. Reload to try again.')
  })
})

describe('a signer on the device that does not answer (PEEKS-26)', () => {
  it('keeps a team’s files and the tree as they were, since the relay was never asked', async () => {
    relay.events = world()
    const { result } = await loaded()
    await failingWhile({ as: 'silent-signer', when: always }, () => result.current.reloadFolder(APIARY))
    expect(statusOf(result.current, APIARY, addressOf(north))).toBe('swarming')
    await failingWhile({ as: 'silent-signer', when: always }, () => result.current.reload())
    expect(result.current.failed).toBe(false)
    expect(statusOf(result.current, APIARY, addressOf(north))).toBe('swarming')
  })
})

describe('an archived file (LTN-2)', () => {
  it('is not in the tree, but its Folder keeps it as read, so Topics can leave it out without reading it again', async () => {
    const { findArchivedAt } = await import('./tree')
    relay.events = [...world(), change(south, 'archived', 'true', APIARY)]
    const { result } = await loaded()
    expect(apiaryOf(result.current)?.contents?.files.map((f) => f.ref)).toEqual([addressOf(north)])
    expect(findArchivedAt(result.current.folders, addressOf(south))?.archived).toBeTruthy()
    expect(findArchivedAt(result.current.folders, addressOf(north))).toBeNull()
  })
})

describe('a read the network dropped is read again on its own (c8260d1f)', () => {
  /** The tree as the person meets it: its first load, with what `failing` matches dropped until the network is back. */
  async function openedWhileDropped(when: (filters: Filter[]) => boolean) {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    relay.events = world()
    relay.failing = { as: 'dropped', when }
    return renderHook(() => useWorkspace())
  }
  const back = async () => {
    relay.failing = null
    await act(() => vi.advanceTimersByTimeAsync(5_000))
  }
  const done = (view: { unmount: () => void }) => {
    view.unmount()
    relay.failing = null
    vi.useRealTimers()
  }

  it('a Folder dropped on the way says it is trying again, and lists its files once the network is back, with no reload', async () => {
    const view = await openedWhileDropped(apiaryOnly)
    try {
      await waitFor(() => expect(apiaryOf(view.result.current)?.failed).toBe(true), { timeout: 4000 })
      expect(groupsOf(view.result.current.folders, none)!.find((g) => g.id === APIARY)!.message).toBe('This could not be read. Trying again.')
      await back()
      await waitFor(() => expect(statusOf(view.result.current, APIARY, addressOf(north))).toBe('swarming'), { timeout: 4000 })
    } finally {
      done(view)
    }
  })

  it('the listing dropped on the way is read again, and every Folder fills, with no reload', async () => {
    const view = await openedWhileDropped(always)
    try {
      await waitFor(() => expect(view.result.current).toMatchObject({ failed: true, retrying: true }), { timeout: 4000 })
      await back()
      await waitFor(() => expect(view.result.current.folders?.every((f) => f.contents)).toBe(true), { timeout: 4000 })
      expect(view.result.current.failed).toBe(false)
    } finally {
      done(view)
    }
  })

  it('a Folder that refuses the reader is not asked again: someone removed is not told it is trying', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    relay.events = world()
    relay.failing = { as: 'refused', when: apiaryOnly }
    const view = renderHook(() => useWorkspace())
    try {
      await waitFor(() => expect(apiaryOf(view.result.current)?.failed).toBe(true), { timeout: 4000 })
      relay.failing = null
      await act(() => vi.advanceTimersByTimeAsync(120_000))
      expect(apiaryOf(view.result.current)).toMatchObject({ contents: null, failed: true })
      expect(groupsOf(view.result.current.folders, none)!.find((g) => g.id === APIARY)!.message).toBe('This could not be read. Reload to try again.')
    } finally {
      done(view)
    }
  })
})
