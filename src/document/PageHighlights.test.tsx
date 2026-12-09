/**
 * A page draws the highlights marked from it (589dd295): a button in the margin where each starts, one button with
 * how many where several start in one block, none for a passage cut from the page and back again on an undo; and the
 * reader rule for which highlights a page draws at all.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import type { FileFields } from '@estiva-app/interop'
import type { SignedEvent } from '@estiva-app/protocol'
import { BlockId, PassageMarks } from '@estiva-app/ui/editor'
import { PageHighlights } from './PageHighlights'
import { highlightsOf, type PageHighlight } from './pageHighlights'

beforeAll(() => {
  const empty = () => ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect
  const rects = () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} }) as unknown as DOMRectList
  for (const proto of [Element.prototype, Range.prototype] as { getClientRects?: unknown; getBoundingClientRect?: unknown }[]) {
    proto.getClientRects = rects
    proto.getBoundingClientRect = empty
  }
})

let editor: Editor | undefined
afterEach(() => {
  cleanup()
  editor?.destroy()
  editor = undefined
})

const PIN = 'a'.repeat(64)
const PAGE = '2f6a1c3e-8b4d-4e2a-9c1f-7d3b5a6e8f01'
const paragraph = (blockId: string, text: string) => ({ type: 'paragraph', attrs: { blockId }, content: [{ type: 'text', text }] })
const TEXT = [paragraph('b1', 'We keep private notes out of the shared view.'), paragraph('b2', 'The Desk comes first.'), paragraph('b3', 'Then the private team.')]

function open(content = TEXT) {
  const holder = document.createElement('div')
  document.body.append(holder)
  editor = new Editor({ element: holder, extensions: [StarterKit, BlockId, PassageMarks], content: { type: 'doc', content } })
  return editor
}

const highlight = (n: number, title: string, word: PageHighlight['word'], blocks: string[][]): PageHighlight => ({
  address: `30852:${'c'.repeat(64)}:0000000${n}-0000-4000-8000-000000000000`,
  title,
  word,
  passages: blocks.map((b) => ({ blocks: b, pin: PIN })),
  author: 'c'.repeat(64),
  createdAt: 1,
  prevs: { title: PIN, word: PIN, deleted: PIN },
})

describe('PageHighlights', () => {
  it('puts a button where each highlight starts, and one with how many where two start in one block', () => {
    const e = open()
    render(<PageHighlights editor={e} highlights={[highlight(1, 'Notes stay private', 'decision', [['b1']]), highlight(2, 'Desk first', 'insight', [['b2']]), highlight(3, 'Order', 'question', [['b2', 'b3']])]} unopened={new Set()} onOpen={() => {}} />)
    expect(screen.getByRole('button', { name: 'Open Notes stay private' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '2 highlights' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Open Desk first' })).toBeNull()
  })

  it('takes a button away when its passage is cut from the page, and brings it back on an undo', () => {
    const e = open()
    render(<PageHighlights editor={e} highlights={[highlight(1, 'Notes stay private', 'decision', [['b1']])]} unopened={new Set()} onOpen={() => {}} />)
    act(() => void e.commands.setContent({ type: 'doc', content: TEXT.slice(1) }, { emitUpdate: false }))
    expect(screen.queryByRole('button', { name: 'Open Notes stay private' })).toBeNull()
    act(() => void e.commands.setContent({ type: 'doc', content: TEXT }, { emitUpdate: false }))
    expect(screen.getByRole('button', { name: 'Open Notes stay private' })).toBeTruthy()
  })

  it('keeps a highlight of two passages while one of them is left, drawn where that one starts', () => {
    const e = open()
    render(<PageHighlights editor={e} highlights={[highlight(1, 'Notes stay private', 'decision', [['b1'], ['b3']])]} unopened={new Set()} onOpen={() => {}} />)
    act(() => void e.commands.setContent({ type: 'doc', content: TEXT.slice(1) }, { emitUpdate: false }))
    expect(screen.getAllByRole('button', { name: 'Open Notes stay private' })).toHaveLength(1)
  })
})

describe('highlightsOf', () => {
  const root = (d: string, tags: string[][]): SignedEvent => ({ id: d.replace(/-/g, '').padEnd(64, '0').slice(0, 64), pubkey: 'c'.repeat(64), kind: 30852, created_at: 1, content: '', sig: '', tags: [['d', d], ['k', 'osnova.highlight'], ...tags] })
  const file = (d: string, tags: string[][], fields: Record<string, string> = {}): FileFields => {
    const r = root(d, tags)
    return { root: r, address: `30852:${r.pubkey}:${d}`, forms: [r], events: [r], fields: Object.fromEntries(Object.entries(fields).map(([k, value]) => [k, { value, id: 'f'.repeat(64), pubkey: r.pubkey, at: 2, event: r }])) }
  }
  const SOURCES = JSON.stringify([{ part: ['b1'], pin: PIN }])
  const marked = (d: string, fields?: Record<string, string>, word = 'decision') => file(d, [['o', PAGE], ['set', 'title', 'Notes'], ['set', 'word', word], ['set', 'sources', SOURCES]], fields)

  it('reads the title and word a highlight was marked with, and the passages added since', () => {
    const added = JSON.stringify([{ part: ['b1'], pin: PIN }, { part: ['b3'], pin: PIN }])
    const [h] = highlightsOf([marked('11111111-1111-4111-8111-111111111111', { sources: added, title: 'Notes stay private' })], PAGE)
    expect(h.title).toBe('Notes stay private')
    expect(h.word).toBe('decision')
    expect(h.passages.map((p) => ('blocks' in p ? p.blocks : []))).toEqual([['b1'], ['b3']])
  })

  it('draws no highlight that was deleted, nor one marked from another page, and still draws an archived one', () => {
    const other = file('44444444-4444-4444-8444-444444444444', [['o', '9e8d7c6b-5a49-4382-a716-0f1e2d3c4b5a'], ['set', 'sources', SOURCES]])
    const files = [marked('22222222-2222-4222-8222-222222222222', { deleted: 'true' }), marked('33333333-3333-4333-8333-333333333333', { archived: 'true' }), other]
    expect(highlightsOf(files, PAGE).map((h) => h.address.split(':')[2])).toEqual(['33333333-3333-4333-8333-333333333333'])
  })

  it('reads a word it does not know as a plain highlight', () => {
    expect(highlightsOf([marked('55555555-5555-4555-8555-555555555555', {}, 'kudos')], PAGE)[0].word).toBeNull()
  })
})
