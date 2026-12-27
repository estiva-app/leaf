import { addrToNaddr } from '@estiva-app/protocol'
import { ToastProvider } from '@estiva-app/ui'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { withAddedApps } from '../test/addedApps'

/*
  ANE-2: a card follows its file while it is drawn. The relay is the seam: `query` answers from the events below, and a
  change arrives as the tab's one connection delivers it, to the watch whose filters it matches.
*/
const query = vi.hoisted(() => vi.fn())
vi.mock('../relay/bridge', () => ({ query: (filters: unknown[]) => query(filters), publish: vi.fn(), viewerPubkey: () => 'c4'.repeat(32) }))

type Event = { id: string; sig: string; pubkey: string; created_at: number; kind: number; tags: string[][]; content: string }
type Filter = Record<string, unknown>
const live = vi.hoisted(() => ({ watches: [] as { filters: Record<string, unknown>[]; listener: (event: unknown) => void; stopped: boolean }[] }))
vi.mock('../relay/client', () => ({
  relayClient: () => ({
    watch: (filters: Filter[], listener: (event: unknown) => void) => {
      const watch = { filters, listener, stopped: false }
      live.watches.push(watch)
      return { stop: () => void (watch.stopped = true) }
    },
  }),
}))

import { CommentCard } from '../comments/CommentCard'
import { ReferencesProvider, useReferences } from './references'

const OWNER = 'd'.repeat(64)
const CRM = '7'.repeat(64)
const TEAM = 'team-1'
const START = 1_800_000_000

let seq = 0
const event = (partial: Partial<Event> & { kind: number }): Event => ({ id: String(++seq).padStart(64, '0'), sig: '', pubkey: OWNER, created_at: START - 5000 + seq, tags: [], content: '', ...partial })
const world: Event[] = withAddedApps([
  event({
    kind: 31990,
    pubkey: CRM,
    tags: [['d', 'crm'], ['k', 'acme.customer']],
    content: JSON.stringify({
      name: 'CRM',
      records: { changeKind: 1851, targetTag: 'a', fieldTag: 'field', valueTag: 'value', order: ['created_at', 'id'], rule: 'last-write-wins-per-field' },
      vocabularies: { stages: [{ value: 'lead', label: 'Lead' }, { value: 'won', label: 'Won' }] },
      projections: { 'acme.customer': { widget: ['card'], noun: 'customer', slots: { title: { fold: 'title' }, status: { fold: 'stage', map: 'stages' } } } },
      actions: [{ id: 'set-stage', label: 'Stage', description: 'Set the stage.', effect: 'writes', appliesTo: 'acme.customer', emits: { kind: 1851, field: 'stage' }, input: { type: 'string', enum: 'stages' } }],
    }),
  }),
]) as Event[]

const change = (d: string, field: string, value: string, at: number) =>
  event({ kind: 1851, created_at: at, tags: [['a', `30852:${OWNER}:${d}`], ['O', d], ['K', 'acme.customer'], ['field', field], ['value', value], ['h', TEAM]] })

/** A customer of its own for each test, since a tab keeps what it read. */
function aCustomer(d: string, name: string) {
  world.push(event({ kind: 30852, tags: [['d', d], ['k', 'acme.customer'], ['h', TEAM], ['set', 'title', name]] }), change(d, 'stage', 'lead', START - 100))
  return `nostr:${addrToNaddr(`30852:${OWNER}:${d}`)}`
}

const matches = (f: Filter) => (e: Event) => {
  if (f.kinds && !(f.kinds as number[]).includes(e.kind)) return false
  if (f.authors && !(f.authors as string[]).includes(e.pubkey)) return false
  if (f.since !== undefined && e.created_at < (f.since as number)) return false
  return Object.entries(f).every(([key, want]) => !key.startsWith('#') || e.tags.some((t) => t[0] === key.slice(1) && (want as string[]).includes(t[1])))
}
/** The relay: every filter on its own; a list read (`fields`) brings each record's changes with it. */
const answer = async (filters: Filter[]) =>
  filters.flatMap((f) => {
    const found = world.filter(matches(f))
    if (!('fields' in f)) return found
    const ids = found.map((e) => e.tags.find((t) => t[0] === 'd')?.[1])
    return [...found, ...world.filter((e) => e.kind === 1851 && ids.includes(e.tags.find((t) => t[0] === 'O')?.[1]))]
  })

const open = () => live.watches.filter((watch) => !watch.stopped)
/** Someone's change reaches the relay, which sends it to every open watch it matches. */
const arrives = (made: Event) => {
  world.push(made)
  for (const watch of open()) if (watch.filters.some((f) => matches(f)(made))) watch.listener(made)
}
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

function Cards({ uris }: { uris: string[] }) {
  return (
    <ToastProvider>
      <ReferencesProvider value={useReferences(uris)}>
        {uris.map((uri) => (
          <CommentCard key={uri} uri={uri} />
        ))}
      </ReferencesProvider>
    </ToastProvider>
  )
}

beforeEach(() => {
  vi.useFakeTimers({ now: START * 1000 })
  query.mockReset().mockImplementation(answer)
  live.watches.length = 0
})
afterEach(async () => {
  cleanup()
  // The watch goes with the last card that drew its files.
  await vi.advanceTimersByTimeAsync(1000)
  vi.useRealTimers()
})

describe('a card follows its file while it is drawn', () => {
  it('shows a status someone else set, with no reload', async () => {
    const uri = aCustomer('c1', 'Northwind')
    render(<Cards uris={[uri]} />)
    await pass(1000)
    expect(screen.getByText('Northwind')).toBeTruthy()
    expect(screen.getByText('Lead')).toBeTruthy()
    arrives(change('c1', 'stage', 'won', START + 1))
    await pass(1000)
    expect(screen.getByText('Won')).toBeTruthy()
    expect(screen.queryByText('Lead')).toBeNull()
  })

  it('hears its cards’ files in one watch, in their own team, and reads once for a burst of changes', async () => {
    const uris = [aCustomer('c2', 'Contoso'), aCustomer('c3', 'Fabrikam')]
    render(<Cards uris={uris} />)
    await pass(1000)
    expect(open()).toHaveLength(1)
    expect(open()[0].filters).toMatchObject([{ kinds: [1851], '#O': ['c2', 'c3'], '#h': [TEAM] }])
    const before = query.mock.calls.length
    arrives(change('c2', 'stage', 'won', START + 1))
    // Longer than the gap kept between two reads, which the test before this one may have started.
    await pass(4000)
    const one = query.mock.calls.length - before
    expect(one).toBeGreaterThan(0)
    arrives(change('c2', 'stage', 'lead', START + 4))
    arrives(change('c3', 'title', 'Fabrikam Ltd', START + 4))
    await pass(3000)
    expect(query.mock.calls.length - before - one).toBe(one)
    expect(screen.getByText('Fabrikam Ltd')).toBeTruthy()
  })

  it('shows the change once the relay answers again, when the read for it failed', async () => {
    const uri = aCustomer('c6', 'Fourth Coffee')
    render(<Cards uris={[uri]} />)
    await pass(4000)
    query.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    arrives(change('c6', 'stage', 'won', START + 4))
    await pass(3000)
    expect(screen.getByText('Lead')).toBeTruthy()
    await pass(12_000)
    expect(screen.getByText('Won')).toBeTruthy()
  })

  it('shows a change saved while the card’s own slow read was out', async () => {
    const uri = aCustomer('c7', 'Lamna')
    // The relay answered from before the change, and its answer took twenty seconds to come.
    query.mockImplementation(async (filters: Filter[]) => {
      const before = await answer(filters)
      await new Promise((done) => setTimeout(done, 20_000))
      return before
    })
    render(<Cards uris={[uri]} />)
    await pass(1000)
    const missed = change('c7', 'stage', 'won', START + 1)
    world.push(missed)
    await pass(80_000)
    query.mockImplementation(answer)
    // The relay sends each new watch what it holds since the time it names.
    for (const watch of open()) if (watch.filters.some((f) => matches(f)(missed))) watch.listener(missed)
    await pass(3000)
    expect(screen.getByText('Won')).toBeTruthy()
  })

  it('keeps following a file drawn in two places once one of them is gone', async () => {
    const uri = aCustomer('c8', 'Proseware')
    render(<Cards uris={[uri]} />)
    const other = render(<Cards uris={[uri]} />)
    await pass(4000)
    other.unmount()
    await pass(1000)
    arrives(change('c8', 'stage', 'won', START + 6))
    await pass(3000)
    expect(screen.getByText('Won')).toBeTruthy()
  })

  it('is not read again for a change to its text, which a card does not draw', async () => {
    const uri = aCustomer('c4', 'Tailspin')
    render(<Cards uris={[uri]} />)
    await pass(1000)
    const before = query.mock.calls.length
    arrives(change('c4', 'description', 'A long note', START + 1))
    await pass(3000)
    expect(query.mock.calls.length).toBe(before)
  })

  it('opened again later, shows what changed while no card drew it', async () => {
    const uri = aCustomer('c5', 'Adatum')
    const { unmount } = render(<Cards uris={[uri]} />)
    await pass(1000)
    unmount()
    await pass(1000)
    expect(open()).toHaveLength(0)
    const missed = change('c5', 'stage', 'won', START + 600)
    world.push(missed)
    await pass(1_200_000)
    render(<Cards uris={[uri]} />)
    await pass(1000)
    // The watch asks from when the file was read, so the relay sends what it holds since.
    for (const watch of open()) if (watch.filters.some((f) => matches(f)(missed))) watch.listener(missed)
    await pass(1000)
    expect(screen.getByText('Won')).toBeTruthy()
  })
})
