/**
 * The lists Leaf reads once and keeps — what an initiative lists on its page and in the sidebar, the rows under an open
 * one in the tree — follow a changed app while they are open (ANE-4), and stay drawn while the read made for it fails.
 */
import type { ForeignObject } from '@estiva-app/interop'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { file, ME, nip44, relay, said, topic } from '../topics/fixtures/topicsRelay'

/* What the workspace's app calls its files now, whether the relay refuses to say, and how a change of it is heard. */
const app = vi.hoisted(() => ({ noun: 'customer', refuse: false, changed: undefined as undefined | ((manifests: unknown[]) => void) }))
const named = <T extends object>(object: T) => ({ ...object, noun: app.noun })
const answer = async <T,>(value: () => T): Promise<T> => {
  if (app.refuse) throw new TypeError('Failed to fetch')
  return value()
}
vi.mock('./bridge', async () => (await import('../topics/fixtures/topicsRelay')).bridge)
vi.mock('../auth/nip44', async () => ({ nip44: (await import('../topics/fixtures/topicsRelay')).nip44 }))
vi.mock('./client', async (original) => ({
  ...(await original<typeof import('./client')>()),
  relayClient: () => ({ state: () => 'live', relay: {}, watchFolders: () => ({ stop: () => {} }) }),
}))
let listed: ForeignObject
vi.mock('@estiva-app/interop', async (original) => ({
  ...(await original<typeof import('@estiva-app/interop')>()),
  // How a change is heard is interop's own to test: here it is said.
  followManifests: (setup: { changed: (manifests: unknown[]) => void }) => {
    app.changed = setup.changed
    return { heard: () => {}, check: async () => {}, stop: () => {} }
  },
  resolveForeignRoots: async () => answer(() => [named(listed)]),
}))
const TEAM = { id: 'team', name: 'Estiva HQ', hasState: true }
const project = { ref: 'project', address: 'project', kind: 30850, naddr: 'naddr1project', noun: 'project', listsChildren: true, slots: { title: { value: 'Website' } }, meta: [], actions: [] } as unknown as ForeignObject
vi.mock('../folders/workspace', async (original) => ({
  ...(await original<typeof import('../folders/workspace')>()),
  readFolders: async () => [TEAM],
  readFolder: async () => ({ files: [project] }),
  readChildren: async () => answer(() => [named(listed)]),
}))
/* Each read of an open page, answered by the test. */
const pageReads: ((file: ForeignObject) => void)[] = []
vi.mock('../document/save', async (original) => ({
  ...(await original<typeof import('../document/save')>()),
  readDocument: () => new Promise<ForeignObject>((resolve) => pageReads.push(resolve)),
}))

const { useLiveDocument } = await import('../document/useLiveDocument')
const { resetTopicChoicesForTests } = await import('../document/fileTopics')
const { useWorkspace } = await import('../folders/useWorkspace')
const { resetTopicReadsForTests } = await import('../topics/topicReads')
const { useSidebarTopics } = await import('../topics/useSidebarTopics')
const { useTopicPage } = await import('../topics/useTopicPage')
const { followApps } = await import('./followApps')

const settle = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const change = (now: Partial<typeof app>) => {
  Object.assign(app, now)
  return act(async () => app.changed?.([]))
}
const nounOf = (files: unknown) => (Array.isArray(files) ? (files as { noun?: string }[])[0]?.noun : files)
/** The tree's own copy of the file, as it was read before the change. */
let inTree: (address: string) => ForeignObject | null
let first: string

const drawn: Record<string, () => () => unknown> = {
  'what an initiative lists, on its page': () => {
    const { result } = renderHook(() => useTopicPage(first.split(':')[2], inTree, true))
    return () => {
      const { state } = result.current
      if (typeof state !== 'object' || !('files' in state)) return state
      return typeof state.files === 'object' && state.files && 'live' in state.files ? nounOf(state.files.live) : state.files
    }
  },
  'what an initiative lists, in the sidebar': () => {
    const { result } = renderHook(() => useSidebarTopics(true, inTree))
    return () => (Array.isArray(result.current) ? nounOf(result.current[0]?.files) : result.current)
  },
  'the rows under an open one in the tree': () => {
    const { result } = renderHook(() => useWorkspace())
    let opened = false
    return () => {
      if (!opened && result.current.folders?.[0]?.contents) {
        opened = true
        act(() => result.current.setOpen(project, true))
      }
      return nounOf(result.current.children.project)
    }
  },
}

let stop = () => {}
beforeEach(() => {
  vi.useFakeTimers()
  relay.reset()
  nip44.refuseDecrypt = false
  Object.assign(app, { noun: 'customer', refuse: false })
  pageReads.length = 0
  resetTopicChoicesForTests()
  resetTopicReadsForTests()
  listed = file(30842, 'Ana')
  const old = named(listed)
  inTree = (address) => (address === listed.address ? old : null)
  first = topic(ME, 'First', [listed])
  said(first, 1_700_000_900)
  stop = followApps()
})
afterEach(() => {
  stop()
  cleanup()
  vi.useRealTimers()
})

describe.each(Object.entries(drawn))('%s', (_what, open) => {
  const opens = async () => {
    const now = open()
    await settle(2_000)
    now()
    await settle(2_000)
    expect(now()).toBe('customer')
    return now
  }

  it('says what a changed app calls it, with no reload', async () => {
    const now = await opens()
    await change({ noun: 'client' })
    await settle(2_000)
    expect(now()).toBe('client')
  })

  it('stays as it was while that read fails, and follows once it is answered', async () => {
    const now = await opens()
    await change({ noun: 'client', refuse: true })
    await settle(1_000)
    expect(now()).toBe('customer')
    app.refuse = false
    await settle(60_000)
    expect(now()).toBe('client')
  })
})

describe('an open page', () => {
  it('keeps what an app that changed twice calls it now, when the read made for its first change is answered last', async () => {
    const opened = { ...named(listed), naddr: 'naddr1page', folder: 'team' } as ForeignObject
    const { result } = renderHook(() => useLiveDocument(opened))
    await settle()
    await act(async () => pageReads.shift()!(opened))
    await change({ noun: 'client' })
    await change({ noun: 'patron' })
    expect(pageReads).toHaveLength(2)
    await act(async () => pageReads[1]({ ...opened, noun: 'patron' }))
    expect(result.current.file.noun).toBe('patron')
    await act(async () => pageReads[0]({ ...opened, noun: 'client' }))
    expect(result.current.file.noun).toBe('patron')
  })
})
