/**
 * What Leaf reads once and keeps — what an initiative lists on its page and in the sidebar, the rows under an open one
 * in the tree, where a signal is used — follows a changed app while it is open (ANE-4), and stays drawn while the read
 * made for it fails.
 */
import type { ForeignObject } from '@estiva-app/interop'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { file, ME, nip44, relay, said, topic } from '../topics/fixtures/topicsRelay'

/* What the workspace's app calls its files now, whether the relay refuses to say, and how a change of it is heard. */
const app = vi.hoisted(() => ({ noun: 'customer', refuse: false as boolean | Error, asked: 0, changed: undefined as undefined | ((manifests: unknown[]) => void) }))
const named = <T extends object>(object: T) => ({ ...object, noun: app.noun, openUrl: `https://acme.test/${app.noun}/ana` })
const answer = async <T,>(value: () => T): Promise<T> => {
  app.asked += 1
  if (app.refuse) throw app.refuse === true ? new TypeError('Failed to fetch') : app.refuse
  return value()
}
vi.mock('./bridge', async () => (await import('../topics/fixtures/topicsRelay')).bridge)
vi.mock('../auth/nip44', async () => ({ nip44: (await import('../topics/fixtures/topicsRelay')).nip44 }))
vi.mock('./client', async (original) => ({
  ...(await original<typeof import('./client')>()),
  relayClient: () => ({ state: () => 'live', relay: {}, watchFolders: () => ({ stop: () => {} }) }),
}))
let listed: ForeignObject
/* When set, a read of what an initiative lists is answered only once it settles. */
let hold: Promise<void> | undefined
vi.mock('@estiva-app/interop', async (original) => ({
  ...(await original<typeof import('@estiva-app/interop')>()),
  // How a change is heard is interop's own to test: here it is said.
  followManifests: (setup: { changed: (manifests: unknown[]) => void }) => {
    app.changed = setup.changed
    return { heard: () => {}, check: async () => {}, stop: () => {} }
  },
  resolveForeignRoots: async () => {
    await hold
    return answer(() => [named(listed)])
  },
  listingsOfFile: async () => [{ address: listed.address }],
}))
const TEAM = { id: 'team', name: 'Estiva HQ', hasState: true }
const projectOf = (ref: string) => ({ ref, address: ref, kind: 30850, naddr: `naddr1${ref}`, noun: 'project', listsChildren: true, slots: { title: { value: ref } }, meta: [], actions: [] }) as unknown as ForeignObject
const project = projectOf('project')
const broken = projectOf('broken')
/* Whether the second project's own rows cannot be reached. */
let brokenIs = false
vi.mock('../folders/workspace', async (original) => ({
  ...(await original<typeof import('../folders/workspace')>()),
  readFolders: async () => [TEAM],
  readFolder: async () => ({ files: [project, broken] }),
  readChildren: async (naddr: string) => {
    if (brokenIs && naddr === broken.naddr) throw new TypeError('Failed to fetch')
    return answer(() => [named(listed)])
  },
}))
/* Each read of an open page, answered by the test. */
const pageReads: ((file: ForeignObject) => void)[] = []
vi.mock('../document/save', async (original) => ({
  ...(await original<typeof import('../document/save')>()),
  readDocument: () => new Promise<ForeignObject>((resolve) => pageReads.push(resolve)),
}))

const { useSignalUses } = await import('../document/useHighlightsBeside')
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
  'where a signal is used': () => {
    const { result } = renderHook(() => useSignalUses('30852:a:signal'))
    return () => result.current?.[0]?.openUrl?.split('/').at(-2)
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
  Object.assign(app, { noun: 'customer', refuse: false, asked: 0 })
  hold = undefined
  brokenIs = false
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

describe('an initiative’s page opened as an app changes', () => {
  it('says what the changed app calls its files, not what the tree still holds', async () => {
    await change({ noun: 'client' })
    const now = drawn['what an initiative lists, on its page']()
    await settle(2_000)
    expect(now()).toBe('client')
  })

  it('shows what its first read brought when the read made for the change cannot be answered', async () => {
    let answerFirst = () => {}
    inTree = () => null
    hold = new Promise((resolve) => (answerFirst = resolve))
    const now = drawn['what an initiative lists, on its page']()
    await settle(100)
    expect(now()).toBe('loading')
    // The first read is let through before the relay is lost to the second.
    hold = Promise.reject(new TypeError('Failed to fetch'))
    hold.catch(() => {})
    await change({ noun: 'customer' })
    answerFirst()
    await settle(1_000)
    expect(now()).toBe('customer')
  })
})

describe('the rows under several open ones', () => {
  it('each follow a changed app, also when one of them cannot be read', async () => {
    const { result } = renderHook(() => useWorkspace())
    await settle(2_000)
    act(() => result.current.setOpen(broken, true))
    act(() => result.current.setOpen(project, true))
    await settle(100)
    brokenIs = true
    await change({ noun: 'client' })
    await settle(1_000)
    expect(nounOf(result.current.children.project)).toBe('client')
    expect(nounOf(result.current.children.broken)).toBe('customer')
    brokenIs = false
    await settle(60_000)
    expect(nounOf(result.current.children.broken)).toBe('client')
  })
})

describe('a read the relay refuses after an app changed', () => {
  it('is not asked again, minute after minute', async () => {
    const { result } = renderHook(() => useSignalUses('30852:a:signal'))
    await settle(100)
    await change({ noun: 'client', refuse: new Error('restricted: not a member of this group'), asked: 0 })
    await settle(10 * 60_000)
    expect(app.asked).toBe(1)
    expect(result.current).toHaveLength(1)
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
