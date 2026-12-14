/**
 * A document in a private team (PRI-8): a member is asked who can see a new page, and an Everyone page is stored and
 * listed on the team's front; someone outside is offered no new page there, and on an Everyone page comments while the
 * page itself stays the members'. Asserted at the wire, on what Leaf publishes, and on what each person sees.
 */
import { BLOCK_DOCUMENT_FORMAT, BODY_SLOT, type FolderContents, type FolderSummary, type ForeignObject } from '@estiva-app/interop'
import { descriptionTextToBlockDocument, serializeBlockDocument, type PublishResult, type UnsignedEvent } from '@estiva-app/protocol'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { drawOnce } from './test/drawOnce'

const published = vi.hoisted(() => [] as UnsignedEvent[])
const yours = vi.hoisted(() => ({ teams: new Set<string>() }))
const MIA = 'b'.repeat(64)

vi.mock('./relay/bridge', () => ({
  viewerPubkey: () => 'a'.repeat(64),
  query: async () => [],
  publish: async (event: UnsignedEvent): Promise<PublishResult> => {
    published.push(event)
    return { ok: true } as PublishResult
  },
}))

vi.mock('./folders/teamsYouAreIn', async () => {
  const actual = await vi.importActual<typeof import('./folders/teamsYouAreIn')>('./folders/teamsYouAreIn')
  return { ...actual, useTeamsRosters: () => ({ yours: yours.teams, members: new Map() }) }
})

const LEAD = '1ead0000-0000-4000-8000-000000000001'
const FRONT = 'f0000000-0000-4000-8000-000000000002'
const QA = 'a78e60b1-a41f-48c9-bcb0-6ceacdee8c69'
const D = 'a1b2c3d4-0000-4000-8000-00000000000b'
const GUIDELINES = `30842:${MIA}:${D}`
// Company guidelines: Mia's page on Leadership's front, which the whole company reads.
const guidelines = {
  ref: 'naddr1guidelines',
  kind: 30842,
  eventId: 'e',
  widget: 'card',
  meta: [],
  actions: [],
  viaRecommendation: false,
  address: GUIDELINES,
  naddr: 'naddr1guidelines',
  folder: FRONT,
  scopedTo: FRONT,
  slots: { title: { value: 'Company guidelines' }, [BODY_SLOT]: { value: serializeBlockDocument(descriptionTextToBlockDocument('Laptops on day one.')), format: 'blocks' } },
} as unknown as ForeignObject
// An issue the viewer filed on Leadership's front in Ship: its title and text are theirs (the front record).
const ISSUE_D = 'b2c3d4e5-0000-4000-8000-00000000000c'
const ISSUE = `30851:${'a'.repeat(64)}:${ISSUE_D}`
const laptops = {
  ref: 'naddr1laptops',
  kind: 30851,
  eventId: 'i',
  widget: 'card',
  meta: [],
  actions: [
    { field: 'title', control: 'text' },
    { field: 'description', control: 'text', format: BLOCK_DOCUMENT_FORMAT },
  ],
  viaRecommendation: false,
  address: ISSUE,
  naddr: 'naddr1laptops',
  folder: FRONT,
  scopedTo: FRONT,
  slots: { title: { value: 'Laptops on day one' }, [BODY_SLOT]: { value: serializeBlockDocument(descriptionTextToBlockDocument('Ana asks.')), format: 'blocks', field: 'description' } },
} as unknown as ForeignObject
const folders: FolderSummary[] = [
  { id: LEAD, name: 'Leadership', hasState: true, private: true, front: FRONT, addresses: [GUIDELINES, ISSUE] },
  { id: QA, name: 'QA', hasState: true, addresses: [] },
] as FolderSummary[]

vi.mock('./folders/workspace', async () => {
  const actual = await vi.importActual<typeof import('./folders/workspace')>('./folders/workspace')
  return {
    ...actual,
    readFolders: async () => folders,
    readFolder: async (id: string): Promise<FolderContents> => ({ ...folders.find((f) => f.id === id)!, files: id === LEAD ? [guidelines, laptops] : [], source: 'state' }),
  }
})

const { App } = await import('./App')
const tag = (event: UnsignedEvent, name: string) => event.tags.find((t) => t[0] === name)?.[1]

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

const PATH = `/document/company-guidelines-${D}`
beforeEach(() => {
  published.length = 0
  window.history.replaceState(null, '', PATH)
})
afterEach(cleanup)

// Drawn once before any test's clock starts: `drawOnce` says why.
await drawOnce(async () => { const fresh = await import('./App'); return <fresh.App /> }, () => screen.getByText('Laptops on day one.'))

async function newDocument(title: string, readers?: RegExp) {
  await userEvent.click((await screen.findAllByRole('button', { name: 'New document' }))[0])
  const dialog = await screen.findByRole('dialog')
  await userEvent.type(within(dialog).getByLabelText('Document title'), title)
  if (readers) await userEvent.click(within(dialog).getByRole('radio', { name: readers }))
  await userEvent.click(within(dialog).getByRole('button', { name: 'Create' }))
  await waitFor(() => expect(published.filter((e) => e.kind === 30842 || e.kind === 1852)).toHaveLength(2))
  return { doc: published.find((e) => e.kind === 30842)!, add: published.find((e) => e.kind === 1852)! }
}

describe('A member makes a page in a private team (PRI-8)', () => {
  beforeEach(() => {
    yours.teams = new Set([LEAD])
  })

  it('is asked who can see it, Leadership only already chosen, and that page is stored and listed inside the team', async () => {
    render(<App />)
    expect(await screen.findByText('Laptops on day one.')).toBeTruthy()
    await userEvent.click((await screen.findAllByRole('button', { name: 'New document' }))[0])
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('radio', { name: /Leadership only/ }).getAttribute('aria-checked')).toBe('true')
    expect(within(dialog).getByRole('radio', { name: /Everyone/ }).getAttribute('aria-checked')).toBe('false')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    const { doc, add } = await newDocument('Budget 2027')
    expect([tag(doc, 'title'), tag(doc, 'h')]).toEqual(['Budget 2027', LEAD])
    expect([tag(add, 'op'), tag(add, 'h'), tag(add, 'o')]).toEqual(['add', LEAD, tag(doc, 'd')])
  })

  it('chooses Everyone, and the page is stored and listed on the team front, which the whole company reads', async () => {
    render(<App />)
    expect(await screen.findByText('Laptops on day one.')).toBeTruthy()
    const { doc, add } = await newDocument('Offsite', /Everyone/)
    expect([tag(doc, 'title'), tag(doc, 'h')]).toEqual(['Offsite', FRONT])
    expect([tag(add, 'op'), tag(add, 'h'), tag(add, 'o')]).toEqual(['add', FRONT, tag(doc, 'd')])
  })

  it('makes a page under an Everyone page: asked nothing, stored and listed on the front with it', async () => {
    render(<App />)
    expect(await screen.findByText('Laptops on day one.')).toBeTruthy()
    await userEvent.click(await screen.findByRole('button', { name: 'More' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'New document inside' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByRole('radio')).toBeNull()
    await userEvent.type(within(dialog).getByLabelText('Document title'), 'Laptops')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(published.filter((e) => e.kind === 30842 || e.kind === 1852)).toHaveLength(2))
    const doc = published.find((e) => e.kind === 30842)!
    const add = published.find((e) => e.kind === 1852)!
    expect([tag(doc, 'h'), tag(doc, 'a')]).toEqual([FRONT, GUIDELINES])
    expect([tag(add, 'h'), tag(add, 'o')]).toEqual([FRONT, tag(doc, 'd')])
  })

  it('sees who reads a page on the front, and may change it', async () => {
    render(<App />)
    expect(await screen.findByText('Laptops on day one.')).toBeTruthy()
    expect(screen.getByText('Leadership · Everyone')).toBeTruthy()
    expect(screen.getByLabelText('Document').getAttribute('contenteditable')).toBe('true')
    expect(screen.getByRole('button', { name: 'More' })).toBeTruthy()
  })
})

describe('Someone outside a private team, on what it shares (PRI-8)', () => {
  beforeEach(() => {
    yours.teams = new Set()
  })

  it('reads the page and may comment on it, and cannot change its text, its title or anything in its menu', async () => {
    render(<App />)
    expect(await screen.findByText('Laptops on day one.')).toBeTruthy()
    expect(screen.getByText('Leadership · Everyone')).toBeTruthy()
    expect(screen.getByLabelText('Document').getAttribute('contenteditable')).toBe('false')
    expect(screen.getByRole('textbox', { name: 'Title' }).getAttribute('contenteditable')).toBe('false')
    expect(await screen.findByLabelText('Comment on this document…')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'More' }))
    expect((await screen.findAllByRole('menuitem')).map((item) => item.textContent)).toEqual(['Copy link'])
  })

  it('keeps the title and text of an issue they filed on the front: their own words stay theirs', async () => {
    window.history.replaceState(null, '', '/o/naddr1laptops')
    render(<App />)
    expect(await screen.findByText('Ana asks.')).toBeTruthy()
    expect(screen.getByRole('textbox', { name: 'Title' }).getAttribute('contenteditable')).toBe('true')
    expect(screen.getByLabelText('Document').getAttribute('contenteditable')).toBe('true')
  })

  it('is not offered the team for a new page', async () => {
    render(<App />)
    expect(await screen.findByText('Laptops on day one.')).toBeTruthy()
    await userEvent.click((await screen.findAllByRole('button', { name: 'New document' }))[0])
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Team' }))
    // The list mounts after the click resolves: wait for its options, as every other picker test here does.
    const offered = (await screen.findAllByRole('option')).map((option) => option.textContent ?? '')
    expect(offered).toHaveLength(1)
    expect(offered[0]).toContain('QA')
    expect(within(dialog).queryByRole('radio')).toBeNull()
  })
})
