import { resolveManifest } from '@estiva-app/interop'
import type { SignedEvent } from '@estiva-app/protocol'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * A page's manifest reads, answered from the tab's one read of every manifest (APP-3). The relay is a fake that
 * answers the filters it is asked as a relay would and records each request, so the tests read what went on the wire.
 */
const relay = vi.hoisted(() => ({
  events: [] as SignedEvent[],
  asked: [] as Record<string, unknown>[][],
  refuse: null as null | ((filters: Record<string, unknown>[]) => boolean),
}))
vi.mock('./bridge', () => ({
  query: async (filters: Record<string, unknown>[]) => {
    relay.asked.push(filters)
    if (relay.refuse?.(filters)) throw new Error('refused')
    const found = new Map<string, SignedEvent>()
    for (const f of filters) {
      const hits = relay.events
        .filter((e) => (f.kinds as number[]).includes(e.kind))
        .filter((e) => !f.authors || (f.authors as string[]).includes(e.pubkey))
        .filter((e) =>
          Object.entries(f).every(([k, v]) => !k.startsWith('#') || e.tags.some((t) => t[0] === k.slice(1) && (v as string[]).includes(t[1]))),
        )
        .sort((a, b) => b.created_at - a.created_at)
        .slice(0, (f.limit as number) ?? Infinity)
      for (const e of hits) found.set(e.id, e)
    }
    return [...found.values()]
  },
}))

const LEAF = 'a'.repeat(64)
const OTHER = 'b'.repeat(64)
const AUTHOR = 'c'.repeat(64)

function manifest(pubkey: string, d: string, name: string, createdAt: number, kinds: string[]): SignedEvent {
  const projections = Object.fromEntries(kinds.map((k) => [k, { noun: 'page', slots: {} }]))
  return {
    id: `${pubkey.slice(0, 4)}-${d}-${createdAt}`,
    pubkey,
    kind: 31990,
    created_at: createdAt,
    content: JSON.stringify({ name, projections }),
    tags: [['d', d], ...kinds.map((k) => ['k', k])],
    sig: '',
  }
}

/** The workspace's list, with these keys as the apps it added (SPEC §2.1). */
const added = (...apps: string[]): SignedEvent => ({
  id: 'list', pubkey: 'e'.repeat(64), kind: 13534, created_at: 1, content: '', sig: '', tags: apps.map((key) => ['member', key, 'app', 'service']),
})

const pointer = { kind: 30842, pubkey: AUTHOR, identifier: 'weekly-plans', relays: [] }
const manifestReads = () => relay.asked.filter((f) => f.some((x) => (x.kinds as number[]).includes(31990)))
const appOf = async (at = pointer) => {
  const { projections, resolveQuery } = await import('./manifests')
  return (await resolveManifest(at, resolveQuery, projections))?.manifest.name
}

beforeEach(() => {
  relay.events = [manifest(OTHER, 'notes', 'Older notes', 100, ['30842']), manifest(LEAF, 'leaf', 'Leaf', 200, ['30842']), added(LEAF, OTHER)]
  relay.asked = []
  relay.refuse = null
})

afterEach(() => {
  vi.useRealTimers()
  vi.resetModules()
})

describe("a page's manifest, from the tab's read of every manifest", () => {
  it('asks the relay for manifests once, for the link words and however many resolves need one', async () => {
    const { declaredManifests } = await import('./manifests')
    const [declared, first] = await Promise.all([declaredManifests(), appOf()])
    await appOf({ ...pointer, pubkey: OTHER })
    expect(first).toBe('Leaf')
    expect(declared.map((e) => e.pubkey)).toEqual([LEAF, OTHER])
    expect(manifestReads()).toHaveLength(1)
  })

  it('leaves out an app the workspace removed, though its newer manifest is still stored', async () => {
    relay.events = [...relay.events.filter((e) => e.kind !== 13534), manifest(OTHER, 'notes-2', 'Removed notes', 300, ['30842']), added(LEAF)]
    const { declaredManifests } = await import('./manifests')
    expect(await appOf()).toBe('Leaf')
    expect((await declaredManifests()).map((e) => e.pubkey)).toEqual([LEAF])
  })

  it("asks again when an answer came without the workspace's list", async () => {
    const list = relay.events.pop()!
    const { declaredManifests } = await import('./manifests')
    expect(await declaredManifests()).toEqual([])
    relay.events.push(list)
    expect((await declaredManifests()).map((e) => e.pubkey)).toEqual([LEAF, OTHER])
  })

  it('asks again after a refused read', async () => {
    relay.refuse = () => true
    const { declaredManifests } = await import('./manifests')
    await expect(declaredManifests()).rejects.toThrow('refused')
    relay.refuse = null
    expect(await declaredManifests()).toHaveLength(2)
  })

  // The words every link Leaf writes takes its readable address from (LIN-5): Ship's word for an issue, here.
  const issueWord = async () => (await import('../linkWords')).linkWords().byKind[30851]
  const withIssues = () => {
    const ship = manifest(OTHER, 'ship', 'Ship', 100, ['30851'])
    ship.tags.push(['web', 'https://ship.example/o/<bech32>', 'naddr'], ['urls', 'https://ship.example/issue/<slug>-<d>', '30851'])
    relay.events = [ship, manifest(LEAF, 'leaf', 'Leaf', 200, ['30842']), added(LEAF, OTHER)]
  }

  it("keeps writing readable links when a later read comes without the workspace's list", async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    withIssues()
    const { declaredManifests } = await import('./manifests')
    await declaredManifests()
    expect(await issueWord()).toBe('issue')
    relay.events = relay.events.filter((e) => e.kind !== 13534)
    vi.advanceTimersByTime(5 * 60_000 + 1)
    expect(await declaredManifests()).toEqual([])
    expect(await issueWord()).toBe('issue')
  })

  it('stops writing links with the words of an app the workspace removed while the tab was open', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    withIssues()
    const { declaredManifests } = await import('./manifests')
    await declaredManifests()
    expect(await issueWord()).toBe('issue')
    relay.events = [...relay.events.filter((e) => e.kind !== 13534), added(LEAF)]
    vi.advanceTimersByTime(5 * 60_000 + 1)
    await declaredManifests()
    expect(await issueWord()).toBeUndefined()
  })

  it('sees a republished manifest once the projection cache would have asked again', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const { declaredManifests } = await import('./manifests')
    await declaredManifests()
    relay.events.push(manifest(OTHER, 'notes-2', 'Newest notes', 300, ['30842']))
    vi.advanceTimersByTime(5 * 60_000 + 1)
    expect((await declaredManifests())[0].created_at).toBe(300)
    expect(manifestReads()).toHaveLength(2)
  })
})
