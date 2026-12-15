/**
 * What Mark as…, a highlight's title, Sort as… and Delete put on the wire (HIGH-4): the highlight's first record filed
 * in the page's team with its passage pinned to a save, and each change after the one it follows, a delete naming
 * whoever marked it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SignedEvent, UnsignedEvent } from '@estiva-app/protocol'

const relay = vi.hoisted(() => ({ sent: [] as (UnsignedEvent | SignedEvent)[], next: 0 }))
vi.mock('../relay/bridge', () => ({
  query: vi.fn(async () => []),
  publish: vi.fn(async (event: UnsignedEvent) => {
    relay.sent.push(event)
    return { ok: true, eventId: 'e'.repeat(64) }
  }),
  viewerPubkey: () => 'a'.repeat(64),
  changeWriter: {
    sign: async (event: UnsignedEvent) => ({ ...event, id: (++relay.next).toString(16).padStart(64, '0'), sig: '' }) as SignedEvent,
    publish: async (event: SignedEvent) => {
      relay.sent.push(event)
      return { ok: true, eventId: event.id }
    },
  },
}))
vi.mock('../relay/manifests', () => ({ resolveQuery: vi.fn(async () => []) }))
const people = vi.hoisted(() => ({ owners: {} as Record<string, string>, unread: false }))
vi.mock('../comments/people', () => ({
  agentOwners: vi.fn(async () => {
    if (people.unread) throw new Error('profiles not read')
    return (author: string) => people.owners[author]
  }),
}))
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { BlockId } from '@estiva-app/ui/editor'
import { blockWords, changeHighlight, deleteHighlight, markPassage, titleFrom } from './highlightWrites'

const ME = 'a'.repeat(64)
const MARKER = 'b'.repeat(64)
const TEAM = '05ed05b2-0687-4be9-a096-7ab21d79fad4'
const PAGE = '2f6a1c3e-8b4d-4e2a-9c1f-7d3b5a6e8f01'
const PIN = 'c'.repeat(64)
const ROOT = 'd'.repeat(64)
const HIGHLIGHT = { address: `30852:${MARKER}:7a1c3e2f-8b4d-4e2a-9c1f-7d3b5a6e8f02`, team: TEAM, prevs: { title: ROOT, word: ROOT, deleted: ROOT } }
const tag = (event: { tags: string[][] }, name: string) => event.tags.find((t) => t[0] === name)
const sets = (event: { tags: string[][] }) => Object.fromEntries(event.tags.filter((t) => t[0] === 'set').map((t) => [t[1], t[2]]))

beforeEach(() => {
  relay.sent = []
  people.owners = {}
  people.unread = false
})

describe('markPassage', () => {
  it('writes a highlight signed by whoever marks it, filed in the page’s team, its words pinned to the save they were marked on', async () => {
    const result = await markPassage({ pageId: PAGE, team: TEAM, title: 'Notes stay private', word: 'concern', passage: { blocks: ['b1'], pin: PIN, quote: { start: 'private notes' } } })
    expect(result.ok).toBe(true)
    const [event] = relay.sent
    expect(event!.kind).toBe(30852)
    expect(event!.pubkey).toBe(ME)
    expect(tag(event!, 'k')?.[1]).toBe('osnova.highlight')
    expect(tag(event!, 'h')?.[1]).toBe(TEAM)
    expect(tag(event!, 'o')?.[1]).toBe(PAGE)
    expect(sets(event!)).toMatchObject({ title: 'Notes stay private', word: 'concern' })
    expect(JSON.parse(sets(event!).sources!)).toEqual([{ part: ['b1'], pin: PIN, quote: { start: 'private notes' } }])
    // No status and nothing to accept: a page is where highlights are made.
    expect(sets(event!).status).toBeUndefined()
    expect(result.ok && result.address).toBe(`30852:${ME}:${tag(event!, 'd')![1]}`)
  })

  it('writes a Signal not sorted yet with no word', async () => {
    await markPassage({ pageId: PAGE, team: TEAM, title: 'Desk first', word: null, passage: { blocks: ['b2'], pin: PIN } })
    expect(sets(relay.sent[0]!).word).toBeUndefined()
  })

  it('titles a passage with no words of its own "Signal", never "Highlight", on the wire', async () => {
    await markPassage({ pageId: PAGE, team: TEAM, title: '', word: null, passage: { blocks: ['b3'], pin: PIN } })
    expect(sets(relay.sent[0]!).title).toBe('Signal')
  })

  it('tells the person in plain words when the mark cannot be made, not the shared package’s own wording', async () => {
    const result = await markPassage({ pageId: PAGE, team: 'not-a-team-id', title: 'Desk first', word: null, passage: { blocks: ['b4'], pin: PIN } })
    expect(result).toEqual({ ok: false, reason: 'It was not marked. Try again.' })
    expect(relay.sent).toHaveLength(0)
  })
})

describe('changeHighlight', () => {
  it('deletes after the change it follows, naming whoever marked it so they can be told', async () => {
    const result = await changeHighlight(HIGHLIGHT, 'deleted', 'true', [MARKER])
    expect(result.ok).toBe(true)
    const [event] = relay.sent
    expect(event!.kind).toBe(1851)
    expect(tag(event!, 'a')?.[1]).toBe(HIGHLIGHT.address)
    expect(tag(event!, 'field')?.[1]).toBe('deleted')
    expect(tag(event!, 'value')?.[1]).toBe('true')
    expect(tag(event!, 'prev')?.[1]).toBe(ROOT)
    expect(tag(event!, 'h')?.[1]).toBe(TEAM)
    expect(event!.tags.filter((t) => t[0] === 'p')).toEqual([['p', MARKER]])
  })

  it('names nobody on a title or a word: only a delete tells', async () => {
    await changeHighlight(HIGHLIGHT, 'title', 'Renamed', [MARKER])
    await changeHighlight(HIGHLIGHT, 'word', 'decision', [MARKER])
    expect(relay.sent.flatMap((e) => e.tags.filter((t) => t[0] === 'p'))).toEqual([])
    expect(relay.sent.map((e) => [tag(e, 'field')?.[1], tag(e, 'value')?.[1]])).toEqual([
      ['title', 'Renamed'],
      ['word', 'decision'],
    ])
  })

  it('brings a deleted one back with the empty value, after the delete', async () => {
    await changeHighlight({ ...HIGHLIGHT, prevs: { ...HIGHLIGHT.prevs, deleted: PIN } }, 'deleted', '')
    expect(tag(relay.sent[0]!, 'value')?.[1]).toBe('')
    expect(tag(relay.sent[0]!, 'prev')?.[1]).toBe(PIN)
  })
})

describe('titleFrom', () => {
  it('starts a title from the first line of the words, cut at a word', () => {
    expect(titleFrom('  We keep private\nnotes out ')).toBe('We keep private')
    const long = 'word '.repeat(40)
    expect(titleFrom(long).endsWith('…')).toBe(true)
    expect(titleFrom(long).length).toBeLessThanOrEqual(81)
  })

  it('a block marked whole whose lines are broken is named by its first line, never two lines run together', () => {
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: [StarterKit, BlockId],
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            attrs: { blockId: 'b1' },
            content: [{ type: 'text', text: 'Submit Goose and OpenSearch grant applications' }, { type: 'hardBreak' }, { type: 'text', text: 'Target: within the next 2 weeks' }],
          },
        ],
      },
    })
    expect(titleFrom(blockWords(editor, ['b1']))).toBe('Submit Goose and OpenSearch grant applications')
    editor.destroy()
  })
})

describe('deleteHighlight', () => {
  const AGENT = 'f'.repeat(64)
  const OWNER = '9'.repeat(64)
  const tells = () => relay.sent.flatMap((e) => e.tags.filter((t) => t[0] === 'p').map((t) => t[1]))

  it('tells whoever marked it', async () => {
    expect((await deleteHighlight({ ...HIGHLIGHT, author: MARKER })).ok).toBe(true)
    expect(tells()).toEqual([MARKER])
  })

  it('tells the person an agent works for, not the agent, when the agent marked it', async () => {
    people.owners = { [AGENT]: OWNER }
    await deleteHighlight({ ...HIGHLIGHT, author: AGENT })
    expect(tells()).toEqual([OWNER])
  })

  it('tells nobody when the one deleting marked it', async () => {
    await deleteHighlight({ ...HIGHLIGHT, author: ME })
    expect(relay.sent).toHaveLength(1)
    expect(tells()).toEqual([])
  })

  it('deletes nothing while it cannot read whom an agent works for, rather than tell the agent', async () => {
    people.unread = true
    expect((await deleteHighlight({ ...HIGHLIGHT, author: AGENT })).ok).toBe(false)
    expect(relay.sent).toEqual([])
  })
})
