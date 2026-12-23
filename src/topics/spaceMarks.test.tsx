/**
 * A team's topic and an initiative are the same kind of file; only the team's own list says which is which. The
 * sidebar's read, on every page, names every topic a team marks. Once it lands, a link in a page and a row in Ctrl+K
 * draw # for such a topic, whether or not you are in it, and ◎ for an initiative (PEE-127; Katerina, 19 Dec).
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ForeignObject, YourTopicsRead } from '@estiva-app/interop'
import { addrToNaddr, type SignedEvent } from '@estiva-app/protocol'
import { AppShell, ToastProvider } from '@estiva-app/ui'
import { useKeptLauncher } from '@estiva-app/launcher'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const ME = 'a'.repeat(64)
const found = vi.hoisted(() => ({ events: [] as SignedEvent[] }))
vi.mock('../relay/client', () => ({ relayClient: () => ({ watchFolders: () => ({ stop: () => {} }), watch: () => ({ stop: () => {} }) }) }))
vi.mock('../relay/bridge', () => ({
  query: vi.fn(async (filters: { kinds?: number[] }[]) => found.events.filter((event) => filters.some((f) => f.kinds?.includes(event.kind)))),
  queryAll: vi.fn(async () => []),
  queryWithMatches: vi.fn(async () => ({ events: [], matches: new Map() })),
  viewerPubkey: () => ME,
}))

import { PageLink } from '../document/PageLink'
import { heldYourTopics } from '../document/fileTopics'
import { ReferencesProvider } from '../document/references'
import { LeafLauncher } from '../launcher/LeafLauncher'
import { captureOpenPage } from '../launcher/openPage'

const TEAM = '05ed05b2-0687-4be9-a096-7ab21d79fad4'
const OWNER = 'b'.repeat(64)
const BUGS = `30840:${OWNER}:11111111-1111-4111-8111-111111111111`
const LAUNCH = `30840:${OWNER}:22222222-2222-4222-8222-222222222222`
const uriOf = (address: string) => `nostr:${addrToNaddr(address, [])}`
const file = (address: string, title: string) =>
  ({ ref: address, address, kind: 30840, noun: 'initiative', eventId: 'e', widget: 'card', appName: 'Peek', slots: { title: { value: title } }, meta: [], actions: [], comments: [], viaRecommendation: true }) as unknown as ForeignObject

/** The sidebar's read lands: you are in no topic, and a team marks #Bugs as its own. */
const topicsLand = () =>
  act(() => heldYourTopics.reload(async () => ({ me: ME, topics: [], at: new Map(), muted: undefined, spaces: new Set([BUGS]) }) as unknown as YourTopicsRead))
/** The mark drawn in here, as a person tells them apart. */
const markIn = (element: Element | undefined) => (element?.querySelector('.tabler-icon-hash') ? '#' : element?.querySelector('.tabler-icon-target') ? '◎' : 'neither')

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {}
})
afterEach(() => {
  cleanup()
  heldYourTopics.clear()
  found.events = []
})

describe('a topic a team marks as its own, that you are not in', () => {
  it('wears # in a chip, a row and a card of a page already open when the topics land; an initiative keeps ◎', async () => {
    const places = ['chip', 'row', 'card'] as const
    render(
      <ToastProvider>
        <ReferencesProvider value={{ [uriOf(BUGS)]: file(BUGS, 'Bugs'), [uriOf(LAUNCH)]: file(LAUNCH, 'Launch') }}>
          {places.map((place) => (
            <div key={place}>
              <div data-testid={`bugs-${place}`}><PageLink uri={uriOf(BUGS)} place={place} editing={false} /></div>
              <div data-testid={`launch-${place}`}><PageLink uri={uriOf(LAUNCH)} place={place} editing={false} /></div>
            </div>
          ))}
        </ReferencesProvider>
      </ToastProvider>,
    )
    await topicsLand()
    expect(places.map((place) => markIn(screen.getByTestId(`bugs-${place}`)))).toEqual(['#', '#', '#'])
    expect(places.map((place) => markIn(screen.getByTestId(`launch-${place}`)))).toEqual(['◎', '◎', '◎'])
    expect(screen.getByTestId('bugs-card').textContent).toContain('Topic')
    expect(screen.getByTestId('launch-card').textContent).toContain('Initiative')
  })

  it('says a topic, not an initiative, when its link names one that is gone', async () => {
    render(
      <ReferencesProvider value={{ [uriOf(BUGS)]: null, [uriOf(LAUNCH)]: null }}>
        <div data-testid="bugs"><PageLink uri={uriOf(BUGS)} place="row" editing={false} /></div>
        <div data-testid="launch"><PageLink uri={uriOf(LAUNCH)} place="row" editing={false} /></div>
      </ReferencesProvider>,
    )
    await topicsLand()
    expect(screen.getByTestId('bugs').textContent).toMatch(/topic/i)
    expect(screen.getByTestId('launch').textContent).toMatch(/initiative/i)
  })

  it('wears # among Ctrl+K’s results, where an initiative wears ◎', async () => {
    const root = (address: string, title: string) =>
      ({ id: address.slice(-12).padStart(64, '0'), pubkey: OWNER, created_at: 1_760_000_000, kind: 30840, tags: [['d', address.split(':')[2]!], ['title', title], ['h', TEAM]], content: '', sig: '' }) as SignedEvent
    found.events = [root(BUGS, 'Bugs in the plan'), root(LAUNCH, 'Launch plan')]
    function Box() {
      const kept = useKeptLauncher(captureOpenPage, (box) => <LeafLauncher {...box} />)
      return <ToastProvider><AppShell nav={null} onSearch={kept.toggle} searchPlaceholder="Search Leaf...">{null}</AppShell>{kept.launcher}</ToastProvider>
    }
    render(<Box />)
    act(() => void fireEvent.keyDown(document, { key: 'k', ctrlKey: true }))
    const field = await waitFor(() => document.querySelector('[data-command-palette-field]') ?? expect.fail('no box'))
    fireEvent.change(field, { target: { value: 'plan' } })
    const row = (title: string) => screen.queryAllByRole('option').find((option) => option.textContent?.includes(title))
    await waitFor(() => expect(row('Launch plan')).toBeTruthy(), { timeout: 3000 })
    await topicsLand()
    expect([markIn(row('Bugs in the plan')), markIn(row('Launch plan'))]).toEqual(['#', '◎'])
  })
})
