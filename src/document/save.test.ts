import { afterEach, describe, expect, it, vi } from 'vitest'

type Sent = { tags: string[][] }
const publish = vi.hoisted(() => vi.fn<(event: { tags: string[][] }) => Promise<{ ok: boolean }>>(async () => ({ ok: true })))
// Every file is written in order (ALL-8): a change is signed, then sent, after the change it follows. Both kinds of send
// land in `publish`, so a test reads one list in the order the relay got them.
const signed = vi.hoisted(() => ({ next: 0 }))
vi.mock('../relay/bridge', () => ({
  query: vi.fn(async () => []),
  publish,
  viewerPubkey: () => 'a'.repeat(64),
  changeWriter: {
    sign: async (event: { tags: string[][] }) => ({ ...event, id: (++signed.next).toString(16).padStart(64, '0'), sig: '' }),
    publish: async (event: { id: string; tags: string[][] }) => ({ ...(await publish(event)), eventId: event.id }),
  },
}))

import { encodeNpub } from '@estiva-app/protocol'
import { BODY_SLOT, type ForeignObject } from '@estiva-app/interop'
import { schnorr } from '@noble/curves/secp256k1'
import { sha256 } from '@noble/hashes/sha256'
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils'
import { query as relayQuery } from '../relay/bridge'
import { buildChange, noteRead, saveCardChoice, saveField, saveText } from './save'

const FOLDER = '05ed05b2-0687-4be9-a096-7ab21d79fad4'
const ADDRESS = `30842:${'b'.repeat(64)}:d1`
/** The page's first record: what its first change of each field follows. */
const ROOT = 'e'.repeat(64)
const PAGE = { address: ADDRESS, folder: FOLDER, eventId: ROOT }

describe("a document's save", () => {
  it("is a 1851 change on the document, carrying the document's own Folder as h, with ts agreeing with created_at", () => {
    const event = buildChange('a'.repeat(64), 1_760_000_000_123, { target: ADDRESS, field: 'description', value: 'text', folder: FOLDER, contentFormat: 'estiva-blocks-1' })
    expect(event.kind).toBe(1851)
    expect(event.created_at).toBe(1_760_000_000)
    expect(event.tags.slice(0, 8)).toEqual([
      ['a', ADDRESS],
      ['O', 'd1'],
      ['K', 'osnova.document'],
      ['field', 'description'],
      ['value', 'text'],
      ['h', FOLDER],
      ['content-format', 'estiva-blocks-1'],
      ['ts', '1760000000123'],
    ])
  })

  it('still builds a change to a file of a named type, which says no type, and one to a team itself says none', () => {
    for (const target of [`30852:${'b'.repeat(64)}:n1`, `39000:${'b'.repeat(64)}:${FOLDER}`]) {
      const event = buildChange('a'.repeat(64), 1_760_000_000_123, { target, field: 'title', value: 'New name', folder: FOLDER })
      expect(event.tags.map((t) => t[0])).toEqual(['a', 'O', 'field', 'value', 'h', 'ts'])
    }
  })

  it('signs with the h of the document it saves, never another, after the change it follows', async () => {
    await saveField(PAGE, 'title', 'New name')
    const sent: Sent = publish.mock.calls.at(-1)![0]
    expect(sent.tags).toContainEqual(['h', FOLDER])
    // Every file is kept in order (ALL-8): a page's first title change follows its first record.
    expect(sent.tags).toContainEqual(['prev', ROOT])
    expect(sent.tags).toContainEqual(['field', 'title'])
    expect(sent.tags.some((t) => t[0] === 'content-format')).toBe(false)
  })

  it('refuses to save a document whose Folder it does not know, rather than publish one readers would ignore', async () => {
    publish.mockClear()
    expect(await saveField({ address: ADDRESS, folder: undefined }, 'title', 'x')).toEqual({ ok: false, reason: 'This cannot be saved from here.' })
    expect(publish).not.toHaveBeenCalled()
  })
})

const QA2 = 'c2'.repeat(32)
const npub = (hex: string) => `nostr:${encodeNpub(hex)}`
/** A page's text as a block document naming `people` with `@` (§13.3 reference marks). */
const textNaming = (words: string, ...people: string[]) =>
  JSON.stringify({
    type: 'doc',
    content: [{ type: 'paragraph', id: 'p1', content: [{ type: 'text', text: words }, ...people.map((p) => ({ type: 'text', text: '@someone', marks: [{ type: 'reference', attrs: { uri: npub(p) } }] }))] }],
  })
const blocks = (content: string) => ({ content, format: 'estiva-blocks-1' })
/** The text the person edited from, as the page showed it when it was read: a text save follows the change holding it. */
const shown = <T extends { content: string }>(text: T): T => {
  noteRead({ address: ADDRESS, eventId: ROOT, prevs: {}, slots: { [BODY_SLOT]: { value: text.content } } as unknown as ForeignObject['slots'] })
  return text
}

describe('a mention in a page (SPEC §11.8)', () => {
  it('saves the text with no p, then adds the person it names anew, as the Add button does', async () => {
    publish.mockClear()
    const result = await saveText(PAGE, blocks(textNaming('Ask ', QA2)), shown(blocks(textNaming('Ask'))))
    expect(result).toEqual({ ok: true, refused: [] })
    expect(publish).toHaveBeenCalledTimes(2)
    const [text, add] = publish.mock.calls.map((call) => call[0] as Sent)
    expect(text.tags).toContainEqual(['field', 'description'])
    expect(text.tags.some((t) => t[0] === 'p')).toBe(false)
    // A file field change (§6.2), signed by the writer: the Add button's own event.
    expect(add).toMatchObject({ kind: 1851, pubkey: 'a'.repeat(64) })
    expect(add.tags).toEqual(expect.arrayContaining([['a', ADDRESS], ['field', `member:${QA2}`], ['value', 'true'], ['h', FOLDER]]))
  })

  it('adds nobody on a typo fix that still names them, so someone who left stays out', async () => {
    publish.mockClear()
    await saveText(PAGE, blocks(textNaming('Ask, ', QA2)), shown(blocks(textNaming('Aks ', QA2))))
    expect(publish).toHaveBeenCalledTimes(1)
  })

  it('says who could not be added when the relay refuses the Add, after the text went through', async () => {
    publish.mockClear()
    publish.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false })
    expect(await saveText(PAGE, blocks(textNaming('Ask ', QA2)), shown({ content: 'Ask' }))).toEqual({ ok: true, refused: [QA2] })
  })

  it('tries a refused Add again on the next save that still names them, and not once the mention is gone', async () => {
    publish.mockClear()
    const result = await saveText(PAGE, blocks(textNaming('Ask, ', QA2)), shown(blocks(textNaming('Ask ', QA2))), [QA2])
    expect(result).toEqual({ ok: true, refused: [] })
    expect(publish).toHaveBeenCalledTimes(2)
    expect(publish.mock.calls[1][0].tags).toContainEqual(['field', `member:${QA2}`])
    publish.mockClear()
    await saveText(PAGE, blocks(textNaming('Ask')), shown(blocks(textNaming('Ask ', QA2))), [QA2])
    expect(publish).toHaveBeenCalledTimes(1)
  })
})

describe("naming a person's agent in a page adds its person, never the agent (CLAU-7)", () => {
  // A real owner key, so the NIP-OA tag on the agent's profile verifies as Estiva ID's does.
  const ownerSecret = new Uint8Array(32).fill(5)
  const OWNER = bytesToHex(schnorr.getPublicKey(ownerSecret))
  const AGENT = 'd'.repeat(64)
  const LONE_BOT = 'e'.repeat(64)
  const auth = bytesToHex(schnorr.sign(sha256(utf8ToBytes(`nostr:agent-auth:${AGENT}:`)), ownerSecret))
  const profile = (pubkey: string, tags: string[][]) => ({ id: pubkey, kind: 0, pubkey, created_at: 1_700_000_000, tags, content: JSON.stringify({ name: 'Claude', bot: true }), sig: '' })
  const adds = () => publish.mock.calls.map((call) => call[0] as Sent).filter((event) => event.tags.some((t) => t[0] === 'field' && t[1].startsWith('member:')))
  const withAgents = () => {
    publish.mockClear()
    vi.mocked(relayQuery).mockImplementation((async () => [profile(AGENT, [['auth', OWNER, '', auth]]), profile(LONE_BOT, [])]) as never)
  }

  it("adds the agent's person when a page names the agent anew, and no Add names the agent", async () => {
    withAgents()
    await saveText(PAGE, blocks(textNaming('Ask ', AGENT)), shown(blocks(textNaming('Ask'))))
    expect(adds().map((add) => add.tags.find((t) => t[0] === 'field')?.[1])).toEqual([`member:${OWNER}`])
  })

  it('adds nobody when a page that named the agent now names its person too, so someone who left stays out', async () => {
    withAgents()
    await saveText(PAGE, blocks(textNaming('Ask ', AGENT, OWNER)), shown(blocks(textNaming('Ask ', AGENT))))
    expect(adds()).toEqual([])
  })

  it('adds nobody for an agent nobody owns', async () => {
    withAgents()
    await saveText(PAGE, blocks(textNaming('Ask ', LONE_BOT)), shown(blocks(textNaming('Ask'))))
    expect(adds()).toEqual([])
  })

  it('adds nobody when a page that named the agent now names only its person', async () => {
    withAgents()
    await saveText(PAGE, blocks(textNaming('Ask ', OWNER)), shown(blocks(textNaming('Ask ', AGENT))))
    expect(adds()).toEqual([])
  })

  it.each([
    ['its person', () => OWNER],
    ['the agent itself, refused while its profile was unread', () => AGENT],
  ])("tries a refused Add again on the next save that still names the agent, as the agent's person, when what was refused was %s", async (_, refused) => {
    withAgents()
    await saveText(PAGE, blocks(textNaming('Ask ', AGENT)), shown(blocks(textNaming('Ask ', AGENT))), [refused()])
    expect(adds().map((add) => add.tags.find((t) => t[0] === 'field')?.[1])).toEqual([`member:${OWNER}`])
  })

  // The profiles answer stays with this block: the bridge's other reads (manifests) answer nothing again.
  afterEach(() => vi.mocked(relayQuery).mockImplementation((async () => []) as never))
})

describe('a change from a card', () => {
  const issue = (over: Partial<ForeignObject> = {}) =>
    ({
      address: '30851:f3:i',
      folder: 'folder-1',
      eventId: ROOT,
      parentField: 'project',
      actions: [
        { id: 'set-status', label: 'Status', control: 'select', field: 'status', current: 'todo', options: [{ value: 'todo', label: 'Todo' }, { value: 'done', label: 'Done' }] },
        { id: 'move', label: 'Project', control: 'select', field: 'project', current: 'p', options: [{ value: 'q', label: 'Done' }] },
        { id: 'rename', label: 'Status', control: 'select', field: 'title', current: '', options: [{ value: 'Taken over', label: 'Done' }] },
      ],
      ...over,
    }) as Pick<ForeignObject, 'address' | 'folder' | 'eventId' | 'actions' | 'archived' | 'parentField'>

  it('writes the status as one change of that field, in the file’s Folder', async () => {
    publish.mockClear()
    expect(await saveCardChoice(issue(), 'set-status', 'done')).toEqual({ ok: true })
    const sent = publish.mock.calls.at(-1)![0]
    expect(sent.tags.filter((t) => ['a', 'field', 'value', 'h'].includes(t[0]))).toEqual([
      ['a', '30851:f3:i'],
      ['field', 'status'],
      ['value', 'done'],
      ['h', 'folder-1'],
    ])
  })

  it('writes what the chosen status means last, as its owner declares it, and nothing for an option with no stage', async () => {
    const staged = issue({
      actions: [{ id: 'set-status', label: 'Status', control: 'select', field: 'status', current: 'todo', options: [{ value: 'todo', label: 'Todo', stage: 'open' }, { value: 'done', label: 'Done', stage: 'done' }, { value: 'someday', label: 'Someday' }] }],
    } as Partial<ForeignObject>)
    publish.mockClear()
    expect(await saveCardChoice(staged, 'set-status', 'done')).toEqual({ ok: true })
    expect(publish.mock.calls.at(-1)![0].tags.at(-1)).toEqual(['stage', 'status', 'done'])
    expect(await saveCardChoice(staged, 'set-status', 'someday')).toEqual({ ok: true })
    expect(publish.mock.calls.at(-1)![0].tags.some((t: string[]) => t[0] === 'stage')).toBe(false)
  })

  const owned = () => issue({ actions: [{ id: 'assign', label: 'Assignee', control: 'pubkey', field: 'assignee', current: '' }] } as Partial<ForeignObject>)

  it('names the person picked, so they become a member and are told, and nobody when it is cleared', async () => {
    publish.mockClear()
    expect(await saveCardChoice(owned(), 'assign', QA2)).toEqual({ ok: true })
    expect(publish.mock.calls.at(-1)![0].tags.filter((t: string[]) => t[0] === 'p')).toEqual([['p', QA2]])
    expect(await saveCardChoice(owned(), 'assign', '')).toEqual({ ok: true })
    expect(publish.mock.calls.at(-1)![0].tags.some((t: string[]) => t[0] === 'p')).toBe(false)
  })

  it('writes nothing for a person who is not a key', async () => {
    publish.mockClear()
    expect((await saveCardChoice(owned(), 'assign', 'Katerina')).ok).toBe(false)
    expect(publish).not.toHaveBeenCalled()
  })

  // ANE-2: a type Leaf was not built for. Its kind does not say its type, and the relay refuses a change that does not.
  it('says the type of a file named by its type, right after its id', async () => {
    const address = `30852:${'b'.repeat(64)}:c1`
    publish.mockClear()
    expect(await saveCardChoice(issue({ address, namedType: 'acme.customer' } as Partial<ForeignObject>), 'set-status', 'done')).toEqual({ ok: true })
    expect(publish.mock.calls.at(-1)![0].tags.slice(0, 5)).toEqual([
      ['a', address],
      ['O', 'c1'],
      ['K', 'acme.customer'],
      ['field', 'status'],
      ['value', 'done'],
    ])
  })

  it('writes nothing for a file archived itself or with its project', async () => {
    publish.mockClear()
    expect((await saveCardChoice(issue({ archived: { by: 'f3', at: 1 } } as Partial<ForeignObject>), 'set-status', 'done')).ok).toBe(false)
    expect((await saveCardChoice(issue({ archived: { by: 'f3', at: 1, with: '30850:f3:p' } } as Partial<ForeignObject>), 'set-status', 'done')).ok).toBe(false)
    expect(publish).not.toHaveBeenCalled()
  })

  it('writes nothing to where a file is filed or to its words, from a card', async () => {
    publish.mockClear()
    expect((await saveCardChoice(issue(), 'move', 'q')).ok).toBe(false)
    expect((await saveCardChoice(issue(), 'rename', 'Taken over')).ok).toBe(false)
    expect(publish).not.toHaveBeenCalled()
  })
})
