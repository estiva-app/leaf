/**
 * Ship's address for an issue, with Leaf's host (RFC 0.5 §7.7): it opens the issue as a Leaf page, and an issue
 * opened at `/o/<naddr>` gets that address in the bar, so swapping the host opens it in Ship.
 */
import type { FolderContents, FolderSummary, ForeignObject } from '@estiva-app/interop'
import { withAddedApps } from './test/addedApps'
import { encodeNaddr, type PublishResult, type SignedEvent } from '@estiva-app/protocol'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { assumeTeamsOpenForTests, forgetInside } from './insideLinks'
import { drawOnce } from './test/drawOnce'
import { MIKY, shipIssue } from './pages/fixtures/shipFiles'

const D = '7fd6a466-5c02-49e5-8cbc-0ce71ab32221'
const TOPIC_D = '5bd936dc-1111-4222-8333-444455556666'
const ISSUE = `30851:${MIKY}:${D}`
const TOPIC = `30840:${MIKY}:${TOPIC_D}`

function event(kind: number, pubkey: string, tags: string[][], content = '{}'): SignedEvent {
  return { id: `${kind}${pubkey}${tags.length}`.slice(0, 64).padEnd(64, '0'), sig: '0'.repeat(128), pubkey, kind, created_at: 1, tags, content }
}
// Ship's and Peek's manifests as production holds them: Ship projects its kinds, Peek opens every file's conversation.
const MANIFESTS = [
  event(
    31990,
    'b'.repeat(64),
    [
      ['d', 'estiva-ship'], ['k', '30850'], ['k', '30851'], ['web', 'https://ship.estiva.app/o/<bech32>', 'naddr'],
      ['urls', 'https://ship.estiva.app/project/<slug>-<d>#block-<block>', '30850'],
      ['urls', 'https://ship.estiva.app/issue/<slug>-<d>#block-<block>', '30851'],
    ],
    JSON.stringify({ projections: { 30850: {}, 30851: {} } }),
  ),
  event(
    31990,
    'c'.repeat(64),
    [['d', 'estiva-peek'], ['k', '30840'], ['web', 'https://peek.estiva.app/o/<bech32>', 'naddr'], ['urls', 'https://peek.estiva.app/topic/<slug>-<d>', '30840']],
    JSON.stringify({ aspect: 'conversation' }),
  ),
]
let held: SignedEvent[] = []

vi.mock('./relay/bridge', () => ({
  viewerPubkey: () => 'a'.repeat(64),
  query: async ([filter]: Record<string, unknown>[]) => {
    const kinds = (filter.kinds as number[] | undefined) ?? []
    if (kinds.includes(31990)) return withAddedApps(MANIFESTS)
    const ds = (filter['#d'] as string[] | undefined) ?? []
    return held.filter((e) => kinds.includes(e.kind) && e.tags.some((t) => t[0] === 'd' && ds.includes(t[1])))
  },
  publish: async (): Promise<PublishResult> => ({ ok: true }) as PublishResult,
  // The read of every topic (interop's readTopics): what the relay holds, filter by filter.
  queryAll: async (filters: Record<string, unknown>[]) =>
    held.filter((e) =>
      filters.some(
        (f) =>
          (!f.kinds || (f.kinds as number[]).includes(e.kind)) &&
          (!f.authors || (f.authors as string[]).includes(e.pubkey)) &&
          Object.entries(f).every(([key, values]) => !key.startsWith('#') || e.tags.some((t) => t[0] === key.slice(1) && (values as string[]).includes(t[1]))),
      ),
    ),
}))

const QA = 'a78e60b1-a41f-48c9-bcb0-6ceacdee8c69'
const folders: FolderSummary[] = [{ id: QA, name: 'QA', hasState: true }]
vi.mock('./folders/workspace', async () => {
  const actual = await vi.importActual<typeof import('./folders/workspace')>('./folders/workspace')
  return {
    ...actual,
    readFolders: async () => folders,
    readFolder: async (id: string): Promise<FolderContents> => ({ ...folders.find((f) => f.id === id)!, files: [], source: 'state' }),
  }
})

function naddrOf(address: string): string {
  const [kind, pubkey, d] = address.split(':')
  return encodeNaddr({ kind: Number(kind), pubkey, identifier: d, relays: [] })
}
const issue: ForeignObject = { ...shipIssue(), address: ISSUE, naddr: naddrOf(ISSUE), openUrl: `https://ship.estiva.app/o/${naddrOf(ISSUE)}` }
const topic: ForeignObject = {
  ...shipIssue(),
  kind: 30840,
  address: TOPIC,
  naddr: naddrOf(TOPIC),
  noun: 'topic',
  actions: [],
  appName: 'Peek',
  openUrl: `https://peek.estiva.app/o/${naddrOf(TOPIC)}`,
  slots: { title: { value: 'Launch chat' } },
}
vi.mock('./document/save', async () => {
  const actual = await vi.importActual<typeof import('./document/save')>('./document/save')
  return { ...actual, readDocument: async (naddr: string) => [issue, topic].find((f) => f.naddr === naddr) ?? null }
})

const { App } = await import('./App')

/* jsdom implements neither `getClientRects` nor `getBoundingClientRect` on text nodes, and ProseMirror calls them on every change. */
beforeAll(() => {
  Element.prototype.scrollIntoView = () => {}
  const rects = () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} }) as unknown as DOMRectList
  const empty = () => ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect
  for (const proto of [Element.prototype, Range.prototype] as { getClientRects?: unknown; getBoundingClientRect?: unknown }[]) {
    proto.getClientRects = rects
    proto.getBoundingClientRect = empty
  }
})

// One tab per test: an App left mounted would move the shared address bar under the next one.
afterEach(cleanup)

beforeEach(() => {
  // Not about private teams: every team counts as open (PRI-5's own tests cover the default).
  forgetInside()
  assumeTeamsOpenForTests()
  held = [event(30851, MIKY, [['d', D]]), event(30840, MIKY, [['d', TOPIC_D]])]
})

const title = issue.slots.title?.value ?? ''
const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

// Drawn once before any test's clock starts: `drawOnce` says why.
held = [event(30851, MIKY, [['d', D]]), event(30840, MIKY, [['d', TOPIC_D]])]
window.history.replaceState(null, '', `/issue/${D}`)
await drawOnce(async () => { const fresh = await import('./App'); return <fresh.App /> }, () => screen.getByRole('textbox', { name: 'Document' }))

describe("Ship's address for an issue, on Leaf's host", () => {
  it('opens the issue as a Leaf page, and the bar takes the slug of its title', async () => {
    window.history.replaceState(null, '', `/issue/${D}`)
    render(<App />)
    expect(await screen.findByRole('textbox', { name: 'Document' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Open in Ship' })).toBeTruthy()
    await waitFor(() => expect(window.location.pathname).toBe(`/issue/${slug}-${D}`))
  })

  it.each([`/issue/${D}`, `/o/${issue.naddr}`])('keeps the same text open, and what is being typed in it, when the bar takes the slug (LFB-31): %s', async (opened) => {
    window.history.replaceState(null, '', opened)
    const drawn = new Set<Element>()
    const isText = '[role="textbox"][aria-label="Document"]'
    const watch = new MutationObserver((changes) => {
      for (const node of changes.flatMap((change) => [...change.addedNodes])) {
        if (!(node instanceof Element)) continue
        for (const box of [node, ...node.querySelectorAll('*')]) if (box.matches(isText)) drawn.add(box)
      }
    })
    watch.observe(document.body, { childList: true, subtree: true })
    onTestFinished(() => watch.disconnect())
    render(<App />)
    await waitFor(() => expect(window.location.pathname).toBe(`/issue/${slug}-${D}`))
    const open = await screen.findByRole('textbox', { name: 'Document' })
    // A second one would be the page drawn again: typing goes nowhere from then on.
    expect(drawn.size).toBe(1)
    expect(drawn.has(open)).toBe(true)
  })

  it('opens an issue at its /o/ address, the one every app answers, and the bar takes its short link', async () => {
    window.history.replaceState(null, '', `/o/${issue.naddr}`)
    render(<App />)
    expect(await screen.findByRole('textbox', { name: 'Document' })).toBeTruthy()
    await waitFor(() => expect(window.location.pathname).toBe(`/issue/${slug}-${D}`))
  })

  it('gives an issue opened at /o/ the address Ship shows it at, on Leaf’s host', async () => {
    window.history.replaceState(null, '', `/o/${issue.naddr}`)
    render(<App />)
    expect(await screen.findByRole('textbox', { name: 'Document' })).toBeTruthy()
    await waitFor(() => expect(window.location.pathname).toBe(`/issue/${slug}-${D}`))
  })

  it('says it cannot be found when two authors hold the `d`', async () => {
    held.push(event(30851, 'e'.repeat(64), [['d', D]]))
    // A path of its own: a path that named a file once names it for the rest of the tab.
    window.history.replaceState(null, '', `/issue/copied-${D}`)
    render(<App />)
    // Changed on purpose: the kit's NoAccessNotice words (ONE-5 step 1), where Leaf said "This could not be found, or you cannot read it.".
    expect(await screen.findByText("You can't open this page")).toBeTruthy()
    expect(screen.queryByRole('textbox', { name: 'Document' })).toBeNull()
  })

  it('says it cannot be found when the address names nothing', async () => {
    window.history.replaceState(null, '', '/issue/00000000-0000-4000-8000-000000000000')
    render(<App />)
    // Changed on purpose: the kit's NoAccessNotice words (ONE-5 step 1), where Leaf said "This could not be found, or you cannot read it.".
    expect(await screen.findByText("You can't open this page")).toBeTruthy()
  })

  it('gives Copy link on a block of the issue as Ship’s block address with Leaf’s host (LTX-6)', async () => {
    const copied: string[] = []
    const was = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => void copied.push(text) } })
    onTestFinished(() => {
      if (was) Object.defineProperty(navigator, 'clipboard', was)
      else delete (navigator as { clipboard?: unknown }).clipboard
    })
    window.history.replaceState(null, '', `/issue/${slug}-${D}`)
    render(<App />)
    const doc = await screen.findByRole('textbox', { name: 'Document' })
    const block = await waitFor(() => {
      const found = doc.querySelector<HTMLElement>('[data-block-id]')
      expect(found).toBeTruthy()
      return found!
    })
    // The handle follows the pointer: over the text, its menu offers the link.
    fireEvent.mouseMove(block)
    fireEvent.click(await screen.findByRole('button', { name: 'Block menu' }))
    await screen.findByRole('menuitem', { name: 'Comment' })
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toContain('Copy link')
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy link' }))
    // jsdom measures every block at the same place, so the handle may stand by any of them.
    const ids = [...doc.querySelectorAll<HTMLElement>('[data-block-id]')].map((b) => b.dataset.blockId)
    await waitFor(() => expect(copied).toHaveLength(1))
    expect(ids.map((id) => `${window.location.origin}/issue/${slug}-${D}#block-${id}`)).toContain(copied[0])
  })

  it("opens a Peek topic's address as Leaf's own page for the topic (LTN-3), rather than Peek's or Home", async () => {
    held = [event(30840, MIKY, [['d', TOPIC_D], ['title', 'Launch chat'], ['h', QA]])]
    window.history.replaceState(null, '', `/topic/${TOPIC_D}`)
    render(<App />)
    // Leaf's initiative page, its name in the page's bar (said once there since brainstorm 1.A, 18 November).
    await waitFor(() => expect(document.querySelector('[data-topic-page]')).not.toBeNull())
    expect(await screen.findAllByText('Launch chat')).not.toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'Open in Peek' })).toBeNull()
    expect(screen.queryByRole('textbox', { name: 'Document' })).toBeNull()
    await waitFor(() => expect(window.location.pathname).toBe(`/topic/launch-chat-${TOPIC_D}`))
  })
})
