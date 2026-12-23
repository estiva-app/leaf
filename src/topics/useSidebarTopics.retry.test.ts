import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { file, ME, nip44, readsTopics, relay, said, topic } from './fixtures/topicsRelay'

/*
  LFB-37: the network drops for a moment while Leaf opens. The teams and Home came back on their own; the sidebar's
  Initiatives stayed on "Reload to try again." until the page was loaded again.
*/

/* `down`: which reads fail now, and as what. A read left out is answered. */
const net = vi.hoisted(() => ({ down: undefined as undefined | ((read: string) => Error | undefined), asked: 0 }))
vi.mock('../relay/bridge', async () => {
  const { bridge } = await import('./fixtures/topicsRelay')
  const cut =
    <A extends unknown[], R>(name: string, read: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      net.asked += 1
      const error = net.down?.(name)
      if (error) throw error
      return read(...args)
    }
  return { ...bridge, query: cut('query', bridge.query), queryAll: cut('queryAll', bridge.queryAll), queryTimes: cut('queryTimes', bridge.queryTimes) }
})
vi.mock('../auth/nip44', async () => ({ nip44: (await import('./fixtures/topicsRelay')).nip44 }))
/* A file outside the tree is read through its app's manifest. */
const outside = vi.hoisted(() => ({ down: false, asked: 0 }))
vi.mock('@estiva-app/interop', async (original) => ({
  ...(await original<typeof import('@estiva-app/interop')>()),
  resolveForeignRoots: async () => {
    outside.asked += 1
    if (outside.down) throw new TypeError('Failed to fetch')
    return []
  },
}))

const { useSidebarTopics } = await import('./useSidebarTopics')
const { resetTopicChoicesForTests } = await import('../document/fileTopics')
const { resetTopicReadsForTests } = await import('./topicReads')
const { resetMutedForTests } = await import('./muted')

const { heardMember, heardReadRefused } = await import('../relay/removed')

const dropped = () => new TypeError('Failed to fetch')
const page = file(30842, 'Launch plan')
const inTree = (address: string) => (address === page.address ? page : null)
const drawn = (state: ReturnType<typeof useSidebarTopics>) => (Array.isArray(state) ? state.map((t) => t.title) : state)
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  relay.reset()
  nip44.refuseDecrypt = false
  net.down = undefined
  net.asked = 0
  heardMember(Infinity)
  outside.down = false
  outside.asked = 0
  resetTopicChoicesForTests()
  resetTopicReadsForTests()
  resetMutedForTests()
  said(topic(ME, 'First', [page]), 1_700_000_900)
  said(topic(ME, 'Second', [page]), 1_700_000_800)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('your initiatives when the network drops as Leaf opens (LFB-37)', () => {
  it('says it is trying again, and draws them once the network is back, with no reload', async () => {
    net.down = dropped
    const { result } = renderHook(() => useSidebarTopics(true, inTree))
    await waitFor(() => expect(result.current).toBe('retrying'))
    net.down = undefined
    await wait(5_000)
    await waitFor(() => expect(drawn(result.current)).toEqual(['First', 'Second']))
  })

  it('keeps asking, each time after a longer wait, while the network stays down', async () => {
    net.down = dropped
    const { result } = renderHook(() => useSidebarTopics(true, inTree))
    await waitFor(() => expect(result.current).toBe('retrying'))
    await wait(5_000)
    const afterSecond = net.asked
    // The second wait is 10 s: nothing is asked half way through it.
    await wait(5_000)
    expect(net.asked).toBe(afterSecond)
    await wait(5_000)
    expect(net.asked).toBeGreaterThan(afterSecond)
    expect(result.current).toBe('retrying')
    net.down = undefined
    await wait(20_000)
    await waitFor(() => expect(drawn(result.current)).toEqual(['First', 'Second']))
  })

  it('on Explore initiatives, comes back from the page’s read of every initiative', async () => {
    net.down = (read) => (read === 'queryAll' ? dropped() : undefined)
    const { result } = renderHook(() => useSidebarTopics(true, inTree, true))
    await waitFor(() => expect(result.current).toBe('retrying'))
    net.down = undefined
    await wait(5_000)
    await waitFor(() => expect(drawn(result.current)).toEqual(['First', 'Second']))
    expect(relay.pagedReads.some(readsTopics)).toBe(true)
  })

  it('on Explore initiatives, comes back when only the read of what is newest was dropped', async () => {
    net.down = (read) => (read === 'queryTimes' || read === 'query' ? dropped() : undefined)
    const { result } = renderHook(() => useSidebarTopics(true, inTree, true))
    await waitFor(() => expect(result.current).toBe('retrying'))
    net.down = undefined
    await wait(5_000)
    await waitFor(() => expect(drawn(result.current)).toEqual(['First', 'Second']))
  })

  it.each([
    ['', false],
    [' on Explore initiatives', true],
  ])('the line stays until they are drawn%s, never blinking while the reads are asked again', async (_where, explore) => {
    const seen: unknown[] = []
    // The first read asked again answers; the next one the section needs is dropped once more.
    net.down = dropped
    const { result } = renderHook(() => {
      const state = useSidebarTopics(true, inTree, explore)
      if (seen.at(-1) !== state) seen.push(state)
      return state
    })
    await waitFor(() => expect(result.current).toBe('retrying'))
    net.down = (read) => (read === 'queryTimes' ? dropped() : undefined)
    await wait(5_000)
    net.down = undefined
    await wait(10_000)
    await waitFor(() => expect(drawn(result.current)).toEqual(['First', 'Second']))
    const states = seen.filter((state) => typeof state === 'string')
    expect(states).toEqual(['loading', 'retrying'])
  })

  it('the line, then the initiatives, stay while the teams are read again after the network came back', async () => {
    const seen: unknown[] = []
    net.down = dropped
    // The teams failed too, so the initiatives are read without waiting for them.
    const { result, rerender } = renderHook(
      ({ ready }) => {
        const state = useSidebarTopics(ready, inTree)
        const now = drawn(state)
        if (JSON.stringify(seen.at(-1)) !== JSON.stringify(now)) seen.push(now)
        return state
      },
      { initialProps: { ready: true } },
    )
    await waitFor(() => expect(result.current).toBe('retrying'))
    net.down = undefined
    rerender({ ready: false })
    await wait(1_000)
    rerender({ ready: true })
    await wait(5_000)
    await waitFor(() => expect(drawn(result.current)).toEqual(['First', 'Second']))
    rerender({ ready: false })
    expect(seen).toEqual(['loading', 'retrying', ['First', 'Second']])
  })

  it('comes back when only the files they list were dropped', async () => {
    said(topic(ME, 'Third', [file(30842, 'Not in the tree')]), 1_700_001_000)
    outside.down = true
    const { result } = renderHook(() => useSidebarTopics(true, inTree))
    await waitFor(() => expect(result.current).toBe('retrying'))
    outside.down = false
    await wait(5_000)
    await waitFor(() => expect(drawn(result.current)).toEqual(['Third', 'First', 'Second']))
  })

  it('does not ask again once the relay refused the reader: it says to reload', async () => {
    net.down = () => new Error('restricted: you are not a member')
    const { result } = renderHook(() => useSidebarTopics(true, inTree))
    await waitFor(() => expect(result.current).toBe('failed'))
    const asked = net.asked
    await wait(120_000)
    expect(net.asked).toBe(asked)
  })

  it('once they are drawn, a read dropped on the way back to the tab leaves them as they are until the next return', async () => {
    const { result } = renderHook(() => useSidebarTopics(true, inTree))
    await waitFor(() => expect(drawn(result.current)).toEqual(['First', 'Second']))
    await wait(61_000)
    net.down = dropped
    const before = net.asked
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    await waitFor(() => expect(net.asked).toBeGreaterThan(before))
    await wait(1_000)
    expect(drawn(result.current)).toEqual(['First', 'Second'])
    // Back within the wait, and one was said in since: they do not move under the pointer.
    net.down = undefined
    said(topic(ME, 'Newer', [page]), 1_700_009_000)
    const asked = net.asked
    await wait(120_000)
    expect(net.asked).toBe(asked)
    expect(drawn(result.current)).toEqual(['First', 'Second'])
  })
})

describe('your initiatives once you are removed from the workspace (LFB-39)', () => {
  it('go at once, without a reload, and are back once the relay answers you again', async () => {
    const { result } = renderHook(() => useSidebarTopics(true, inTree))
    await waitFor(() => expect(drawn(result.current)).toEqual(['First', 'Second']))
    act(() => heardReadRefused('query failed: relay_membership_required'))
    expect(result.current).toBe('failed')
    // Another read failing some other way says nothing about being let in again.
    act(() => heardReadRefused('Failed to fetch'))
    act(() => heardReadRefused('restricted: not a channel member'))
    expect(result.current).toBe('failed')
    act(() => heardMember(Infinity))
    expect(drawn(result.current)).toEqual(['First', 'Second'])
  })

  it('stay when one team, or a wait, is all the relay refused', async () => {
    const { result } = renderHook(() => useSidebarTopics(true, inTree))
    await waitFor(() => expect(drawn(result.current)).toEqual(['First', 'Second']))
    act(() => heardReadRefused('restricted: not a channel member'))
    act(() => heardReadRefused('query failed: rate-limited: quota exceeded; retry in 3s'))
    expect(drawn(result.current)).toEqual(['First', 'Second'])
  })
})
