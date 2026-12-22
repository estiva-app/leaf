import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { Editor } from '@tiptap/react'
import type { ReferenceCandidate } from '@estiva-app/conversation'
import type { ForeignObject, TopicsRead } from '@estiva-app/interop'

vi.mock('../relay/bridge', () => ({ query: vi.fn(async () => []), queryAll: vi.fn(async () => []), publish: vi.fn(), viewerPubkey: () => rows.me }))

/*
  The rows interop builds from a Folder's files and from relay search, given
  here: interop's own tests hold how a summary and an issue's caption are read
  off a file. What Leaf is tested for is what `[` shows and what a pick saves.
*/
const rows = vi.hoisted(() => ({ folder: [] as ReferenceCandidate[], search: [] as ReferenceCandidate[], topics: [] as ReferenceCandidate[], me: null as string | null, readTopics: async (): Promise<unknown> => ({ topics: [] }) }))
vi.mock('@estiva-app/interop', async (original) => ({
  ...(await original<typeof import('@estiva-app/interop')>()),
  // A Folder's files are its first tier; every topic you can open is offered with the search's.
  fileCandidates: vi.fn(async (files: { archived?: object }[], tier: number) => (tier === 2 ? rows.topics.slice(0, files.length) : rows.folder)),
  readTopics: () => rows.readTopics(),
  searchFileReferences: vi.fn(async (text: string) => rows.search.filter((r) => r.title.toLowerCase().includes(text.toLowerCase()))),
}))

import { LiveDocument } from './LiveDocument'
import { useReferencePage } from './referencePicker'
import { heldTopics, resetTopicChoicesForTests } from './fileTopics'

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
afterEach(() => {
  cleanup()
  rows.folder = []
  rows.search = []
  rows.topics = []
  rows.me = null
  resetTopicChoicesForTests()
  vi.useRealTimers()
})

type EditorBox = HTMLElement & { editor: Editor }
const page = () => screen.getByRole('textbox', { name: 'Document' }) as EditorBox
const ready = async () => {
  await waitFor(() => expect(page().editor.isInitialized).toBe(true))
  return page()
}
/* jsdom cannot type into a contenteditable: text goes in through the editor's own command, after focusing it as a browser would. */
const type = (box: EditorBox, text: string) => {
  act(() => {
    box.editor.commands.focus('end')
    fireEvent.focus(box)
  })
  act(() => void box.editor.chain().insertContent(text).run())
}
const press = (box: EditorBox, key: string) =>
  act(async () => {
    box.editor.view.someProp('handleKeyDown', (handle) => handle(box.editor.view, new KeyboardEvent('keydown', { key })))
  })
const options = async () => (await screen.findAllByRole('option')).map((o) => o.textContent ?? '')

const HERE = '30842:' + 'a'.repeat(64) + ':here'
const file = (d: string, title: string, more: Partial<ReferenceCandidate> = {}): ReferenceCandidate => ({
  id: `30851:${'b'.repeat(64)}:${d}`,
  uri: `nostr:naddr-${d}`,
  type: 'issue',
  kind: 30851,
  title,
  caption: '',
  tier: 0,
  ...more,
})

type Commit = (saved: { content: string; format?: string }) => Promise<boolean>

/**
 * A Leaf page open in a Folder, as App wires it: the page publishes its
 * Folder's files as `[`'s first tier. Each test's Folder is its own listing,
 * as each read of a Folder is.
 */
function Page({ onCommit = vi.fn<Commit>(async () => true), address = HERE, folder }: { onCommit?: Commit; address?: string; folder: ForeignObject[] }) {
  useReferencePage({ address, folder })
  return <LiveDocument key={address} value="" format="blocks" changedBy={null} onCommit={onCommit} onLeftUnsaved={vi.fn()} />
}

describe('[ on a Leaf page', () => {
  it("offers the Folder's files, each with its summary as the second line, and an issue's ref and project beside the title", async () => {
    rows.folder = [
      file('ledger', 'Quokka ledger', { caption: 'SUM-9 · Finance', summary: 'Match the quokka ledger to the bank' }),
      file('plain', 'Quokka plain', { caption: 'SUM-10 · Finance' }),
    ]
    render(<Page folder={[]} />)
    const box = await ready()
    type(box, '[quok')
    await waitFor(async () => expect(await options()).toHaveLength(2))
    const [ledger, plain] = screen.getAllByRole('option')
    expect(ledger.textContent).toContain('Quokka ledger')
    expect(ledger.textContent).toContain('Match the quokka ledger to the bank')
    expect(ledger.textContent).toContain('SUM-9 · Finance')
    // No summary: today's row, the caption as its second line.
    expect(plain.textContent).toContain('Quokka plain')
    expect(plain.textContent).toContain('SUM-10 · Finance')
  })

  it('offers the page you are writing in only once its name is typed (Miky, 22 Dec, PEE-119)', async () => {
    rows.folder = [file('other', 'Quokka other'), { ...file('here', 'Quokka here', { type: 'document', kind: 30842 }), id: HERE }]
    render(<Page folder={[]} />)
    const box = await ready()
    type(box, '[')
    await waitFor(async () => expect(await options()).toEqual([expect.stringContaining('Quokka other')]))
    type(box, 'quokka here')
    await waitFor(async () => expect(await options()).toEqual([expect.stringContaining('Quokka here')]))
  })

  it("still offers the Folder's files after you open another page in the same Folder", async () => {
    const OTHER = '30842:' + 'a'.repeat(64) + ':other'
    rows.folder = [file('ledger', 'Quokka ledger'), { ...file('other', 'Quokka other page', { type: 'document', kind: 30842 }), id: OTHER }]
    // The tree's listing: one array for every page in the Folder.
    const folder: ForeignObject[] = []
    const view = render(<Page folder={folder} />)
    await ready()
    view.rerender(<Page folder={folder} address={OTHER} />)
    const box = await ready()
    type(box, '[quok')
    await waitFor(async () => expect(await options()).toContainEqual(expect.stringContaining('Quokka ledger')))
  })

  it('finds a file outside the Folder by its title once you type', async () => {
    rows.search = [file('far', 'Wombat roadmap', { tier: 2, summary: 'Where the wombats go next' })]
    render(<Page folder={[]} />)
    const box = await ready()
    type(box, '[wombat')
    await waitFor(async () => expect((await options()).join()).toContain('Where the wombats go next'))
  })

  // Katerina, 19 Dec: #Bugs could not be referenced, and a topic showed an initiative's icon.
  it("offers a topic somebody else made by its name, with the # when it is a team's; never an archived one (PEE-118, PEE-119)", async () => {
    const topic = (d: string, title: string) => file(d, title, { id: `30840:${'b'.repeat(64)}:${d}`, type: 'topic', kind: 30840, tier: 2 })
    // In the read's order: the archived one is last, and is left out before the rows are built.
    rows.topics = [topic('bugs', 'Wombat bugs'), topic('launch', 'Wombat launch'), topic('old', 'Wombat archive')]
    const topics = rows.topics.map((row, n) => ({ address: row.id, space: n !== 1, object: n === 2 ? { archived: { at: 1 } } : {} }))
    await heldTopics.reload(async () => ({ me: 'c'.repeat(64), topics, membership: {} }) as unknown as TopicsRead)
    render(<Page folder={[]} />)
    const box = await ready()
    type(box, '[')
    // The list is open before the first letter, as it is for a person typing.
    await act(async () => {})
    type(box, 'wombat')
    await waitFor(async () => expect((await options()).map((text) => text.replace(/\s*↩.*$/, '')).sort()).toEqual(expect.arrayContaining(['Wombat bugs', 'Wombat launch'])))
    expect((await options()).join()).not.toContain('Wombat archive')
    const hash = (name: string) => screen.getByRole('option', { name: new RegExp(name) }).querySelector('.tabler-icon-hash')
    expect(hash('Wombat bugs')).not.toBeNull()
    expect(hash('Wombat launch')).toBeNull()
  })

  describe('topics the tab read a while ago', () => {
    const bugs = file('bugs', 'Wombat bugs', { id: `30840:${'b'.repeat(64)}:bugs`, type: 'topic', kind: 30840, tier: 2 })
    const read = (object: object) => ({ me: 'c'.repeat(64), topics: [{ address: bugs.id, folder: 'f', space: true, object }], membership: {} }) as unknown as TopicsRead
    const typeWombat = async (word: string) => {
      const box = await ready()
      type(box, '[')
      await act(async () => {})
      type(box, word)
    }
    const names = async () => (await options()).map((text) => text.replace(/\s*↩.*$/, ''))

    it('finds one by the name it was given since (PEE-118)', async () => {
      rows.topics = [bugs]
      rows.search = [{ ...bugs, title: 'Quagga defects' }, file('other', 'Quagga other')]
      await heldTopics.reload(async () => read({}))
      render(<Page folder={[]} />)
      await typeWombat('quagga')
      await waitFor(async () => expect((await names()).join()).toContain('Quagga defects'))
    })

    it.each([
      ['archived since', async () => read({ archived: { at: 1 } })],
      ['in a workspace that removed you', async () => Promise.reject(new Error('query failed: relay_membership_required'))],
    ])('does not offer one %s (PEE-118)', async (_when, readTopics) => {
      vi.useFakeTimers({ toFake: ['Date'] })
      rows.topics = [bugs]
      await heldTopics.reload(async () => read({}))
      vi.setSystemTime(Date.now() + 6 * 60_000)
      rows.me = 'c'.repeat(64)
      rows.readTopics = readTopics
      render(<Page folder={[]} />)
      await typeWombat('wombat')
      await waitFor(async () => expect((await names()).join()).not.toContain('Wombat bugs'))
    })
  })

  it('a pick saves the file as a nostr: reference in the page', async () => {
    rows.folder = [file('ledger', 'Quokka ledger', { summary: 'Match the quokka ledger to the bank' })]
    const onCommit = vi.fn<Commit>(async () => true)
    render(<Page onCommit={onCommit} folder={[]} />)
    const box = await ready()
    type(box, '[quok')
    await screen.findByRole('option')
    await press(box, 'Enter')
    act(() => void fireEvent.blur(box))
    await waitFor(() => expect(onCommit).toHaveBeenCalledTimes(1))
    const saved = onCommit.mock.calls[0][0].content
    expect(saved).toContain('nostr:naddr-ledger')
    expect(saved).not.toContain('[quok')
  })
})

describe('`[` in a comment box (widget review, item 19)', () => {
  const COMMENT = { id: 'c'.repeat(64), by: 'b'.repeat(64), at: 1_760_000_000, body: 'See https://ship.estiva.app/issue/draft-the-onboarding-checklist-1 before Friday' }
  const nameOf = () => 'QA-1'

  it('lists Files first, then Messages, in every app’s order', async () => {
    const { commentReferenceSections } = await import('./referencePicker')
    expect(commentReferenceSections({ here: [COMMENT], rest: [] }, '', nameOf).map((section) => section.label)).toEqual(['Files', 'Messages'])
  })

  it('finds a comment by its own words, never by the raw text of a link in it', async () => {
    const { commentReferenceSections } = await import('./referencePicker')
    const messages = (typed: string) => commentReferenceSections({ here: [COMMENT], rest: [] }, typed, nameOf).find((s) => s.label === 'Messages')!.items
    expect(messages('Friday')).toHaveLength(1)
    expect(messages('onboarding')).toHaveLength(0)
  })
})
