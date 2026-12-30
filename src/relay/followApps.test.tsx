/**
 * An open tab follows the workspace's apps (ANE-4): what an app's changed manifest draws differently is drawn anew, with
 * no reload, and a read that fails never takes a card or a page off the screen.
 */
import type { SignedEvent } from '@estiva-app/protocol'
import { act, cleanup, render, renderHook, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const APP = 'a'.repeat(64)
const D = 'f78c3b96-2a3b-4d92-910a-ac25aba672cd'
const FILE = `30852:${'b'.repeat(64)}:${D}`

const relay = vi.hoisted(() => ({ stage: 'Lead', added: true, refuse: false, asked: 0, at: 1, push: [] as ((event: unknown) => void)[] }))
const manifest = () =>
  ({
    id: `manifest-${relay.at}`, sig: 's', pubkey: APP, kind: 31990, created_at: relay.at,
    tags: [['d', 'acme'], ['k', '30852'], ['web', 'https://acme.test/o/<bech32>', 'naddr'], ['urls', 'https://acme.test/customer/<slug>-<d>', '30852'], ['k', '30851'], ['urls', 'https://acme.test/ticket/<slug>-<d>', '30851']],
    content: JSON.stringify({ name: 'Acme', projections: { 30851: { title: { tag: 'title' } } } }),
  }) as unknown as SignedEvent
const list = () =>
  ({ id: `list-${relay.at}`, sig: 's', pubkey: 'f'.repeat(64), kind: 13534, created_at: relay.at, content: '', tags: relay.added ? [['member', APP, 'app']] : [] }) as unknown as SignedEvent
const file = () => ({ ref: FILE, address: FILE, kind: 30852, eventId: 'e', widget: 'card', noun: 'customer', slots: { title: { value: `Ana, ${relay.added ? relay.stage : 'plain'}` } }, meta: [], actions: [], viaRecommendation: false })
const answer = async () => {
  relay.asked += 1
  if (relay.refuse) throw new TypeError('Failed to fetch')
  return file()
}

vi.mock('@estiva-app/interop', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@estiva-app/interop')>()),
  // The copy on this device holds none of these files.
  resolveForeignObjects: async (references: string[], read: { copy?: true }) => {
    if (read.copy) return {}
    const found = await answer()
    return Object.fromEntries(references.map((reference) => [reference, found]))
  },
}))
vi.mock('./copyReads', async (importOriginal) => {
  const real = await importOriginal<typeof import('./copyReads')>()
  return { ...real, fromCopy: { ...real.fromCopy, query: Object.assign(async () => [], { copy: true }) } }
})
vi.mock('./bridge', () => ({
  publish: vi.fn(),
  viewerPubkey: () => 'c4'.repeat(32),
  query: async (filters: { kinds?: number[] }[]) => {
    const kinds = new Set(filters.flatMap((filter) => filter.kinds ?? []))
    return [...(kinds.has(31990) ? [manifest()] : []), ...(kinds.has(13534) ? [list()] : [])]
  },
}))
vi.mock('./client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./client')>()),
  relayClient: () => ({
    state: () => 'live',
    relay: {
      subscribe: (_filters: unknown, onEvent: (event: unknown) => void, options: { onEose: () => void }) => {
        relay.push.push(onEvent)
        options.onEose()
        return { close: () => { relay.push = relay.push.filter((each) => each !== onEvent) } }
      },
    },
  }),
}))
vi.mock('../document/save', async (importOriginal) => ({ ...(await importOriginal<typeof import('../document/save')>()), readDocument: () => answer() }))

import { PageLink } from '../document/PageLink'
import { ReferencesProvider, useReferences } from '../document/references'
import { linkWords } from '../linkWords'
import { useFileByAddress } from '../pages/useFileByAddress'
import { followApps } from './followApps'
import { declaredManifests } from './manifests'

/** What the relay holds from now on: newer than anything before it. */
const change = (now: Partial<typeof relay>) => Object.assign(relay, now, { at: relay.at + 1 })

let stop = () => {}
const settle = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const publish = (event: SignedEvent) => act(async () => { for (const each of relay.push) each(event) })
/** A tab reads the apps within 2.5 s of hearing a change, and a file drawn a moment ago again within ten more. */
const HEARD_MS = 15_000

function Row() {
  return (
    <ReferencesProvider value={useReferences([FILE])}>
      <PageLink uri={FILE} place="row" />
    </ReferencesProvider>
  )
}
const open = async () => {
  stop = followApps()
  render(<Row />)
  const page = renderHook(() => useFileByAddress(FILE))
  await declaredManifests()
  await settle(100)
  return () => page.result.current.file?.slots.title?.value
}

beforeEach(() => {
  vi.useFakeTimers()
  Object.assign(relay, { asked: 0, push: [] })
})
afterEach(async () => {
  // The next test opens on the apps as they were first.
  change({ stage: 'Lead', added: true, refuse: false })
  await publish(manifest())
  await publish(list())
  await settle(HEARD_MS)
  stop()
  cleanup()
  // Nothing waits on a timer that goes with this clock.
  await settle(60_000)
  vi.useRealTimers()
})

describe('an app the workspace added', () => {
  it('publishes its manifest again: the row and the open page say so with no reload', async () => {
    const page = await open()
    expect(screen.getByText('Ana, Lead')).toBeTruthy()
    expect(page()).toBe('Ana, Lead')
    change({ stage: 'Prospect' })
    await publish(manifest())
    await settle(HEARD_MS)
    expect(screen.getByText('Ana, Prospect')).toBeTruthy()
    expect(page()).toBe('Ana, Prospect')
  })

  it('is removed: its file goes plain and its links lose its word', async () => {
    const page = await open()
    expect(linkWords().byKind[30851]).toBe('ticket')
    change({ added: false })
    await publish(list())
    await settle(HEARD_MS)
    expect(screen.getByText('Ana, plain')).toBeTruthy()
    expect(page()).toBe('Ana, plain')
    expect(linkWords().byKind[30851]).toBeUndefined()
  })

  it('keeps its row and page drawn while the relay refuses the read, and changes them once it answers', async () => {
    const page = await open()
    change({ stage: 'Prospect' })
    relay.refuse = true
    await publish(manifest())
    await settle(HEARD_MS)
    expect(screen.getByText('Ana, Lead')).toBeTruthy()
    expect(page()).toBe('Ana, Lead')
    relay.refuse = false
    await settle(60_000)
    expect(screen.getByText('Ana, Prospect')).toBeTruthy()
    expect(page()).toBe('Ana, Prospect')
  })

  it('changes nothing: what is on screen is not read again', async () => {
    await open()
    const before = relay.asked
    await publish(manifest())
    await publish(list())
    await settle(10 * 60_000)
    expect(relay.asked).toBe(before)
  })
})
