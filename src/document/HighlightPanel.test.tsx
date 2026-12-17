/**
 * A highlight opened beside its page (HIGH-4): its words as marked and where they stand now — still there, edited
 * since, or cut from the page — "1 of 2" with Next for two passages, Sort as… only on a Highlight not sorted yet, and
 * Delete only where the page can be changed.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { BlockId, PassageMarks } from '@estiva-app/ui/editor'
import type { PageHighlight } from './pageHighlights'

// The highlight's comments are the page's comments column, tested on its own.
vi.mock('../comments/CommentsColumn', () => ({ CommentsColumn: () => null }))
import { HighlightPanel } from './HighlightPanel'

beforeAll(() => {
  const empty = () => ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect
  const rects = () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} }) as unknown as DOMRectList
  for (const proto of [Element.prototype, Range.prototype] as { getClientRects?: unknown; getBoundingClientRect?: unknown; scrollIntoView?: unknown }[]) {
    proto.getClientRects = rects
    proto.getBoundingClientRect = empty
  }
  ;(Element.prototype as { scrollIntoView?: unknown }).scrollIntoView = () => {}
})

let editor: Editor | undefined
afterEach(() => {
  cleanup()
  editor?.destroy()
  editor = undefined
})

const PIN = 'a'.repeat(64)
const paragraph = (blockId: string, text: string) => ({ type: 'paragraph', attrs: { blockId }, content: [{ type: 'text', text }] })
function page(...blocks: [string, string][]) {
  const holder = document.createElement('div')
  document.body.append(holder)
  editor = new Editor({ element: holder, extensions: [StarterKit, BlockId, PassageMarks], content: { type: 'doc', content: blocks.map(([id, text]) => paragraph(id, text)) } })
  return editor
}
const highlight = (passages: PageHighlight['passages'], word: PageHighlight['word'] = 'concern'): PageHighlight => ({
  address: `30852:${'c'.repeat(64)}:00000001-0000-4000-8000-000000000000`,
  team: '05ed05b2-0687-4be9-a096-7ab21d79fad4',
  title: 'Notes stay private',
  word,
  passages,
  author: 'c'.repeat(64),
  createdAt: 1,
  prevs: { title: PIN, word: PIN, deleted: PIN },
})
const props = { onTitle: async () => true as const, onSort: () => {}, onDelete: () => {}, onClose: () => {} }

describe('HighlightPanel', () => {
  it('shows the words as marked while they are on the page', () => {
    const e = page(['b1', 'We keep private notes out of the shared view.'])
    render(<HighlightPanel {...props} readOnly={false} editor={e} highlight={highlight([{ blocks: ['b1'], pin: PIN, quote: { start: 'private notes' } }])} />)
    expect(screen.getByText('private notes')).toBeTruthy()
    expect(screen.getByText('As marked')).toBeTruthy()
  })

  it('shows a block marked whole by its words now, a line break between two words read as a space, never run together', () => {
    const holder = document.createElement('div')
    document.body.append(holder)
    const lines = [{ type: 'text', text: 'Submit the grant applications' }, { type: 'hardBreak' }, { type: 'text', text: 'Target: within two weeks' }]
    editor = new Editor({ element: holder, extensions: [StarterKit, BlockId, PassageMarks], content: { type: 'doc', content: [{ type: 'paragraph', attrs: { blockId: 'b1' }, content: lines }] } })
    render(<HighlightPanel {...props} readOnly={false} editor={editor} highlight={highlight([{ blocks: ['b1'], pin: PIN }])} />)
    expect(screen.getByText(/applications Target: within two weeks/)).toBeTruthy()
  })

  it('says a passage cut from the page is no longer on it, and still shows its words', () => {
    const e = page(['b2', 'The Desk comes first.'])
    render(<HighlightPanel {...props} readOnly={false} editor={e} highlight={highlight([{ blocks: ['b1'], pin: PIN, quote: { start: 'private notes' } }])} />)
    expect(screen.getByText('This passage is no longer on the page.')).toBeTruthy()
    expect(screen.getByText('private notes')).toBeTruthy()
  })

  it('lists the Ship projects it was added to and the issue made from it in a Used in section, each opening there; none, no section', () => {
    const e = page(['b1', 'We keep private notes out of the shared view.'])
    const marked = highlight([{ blocks: ['b1'], pin: PIN, quote: { start: 'private notes' } }])
    const usedIn = [
      { address: `30850:${'b'.repeat(64)}:p1`, title: 'Launch', kind: 'project' as const, openUrl: 'https://ship.estiva.app/project/launch' },
      { address: `30850:${'b'.repeat(64)}:p2`, title: 'Signals', kind: 'project' as const },
      { address: `30851:${'b'.repeat(64)}:i1`, title: 'Keep the reading list short', kind: 'issue' as const, openUrl: 'https://ship.estiva.app/issue/i1' },
    ]
    render(<HighlightPanel {...props} readOnly={false} editor={e} highlight={marked} usedIn={usedIn} />)
    const section = screen.getByRole('region', { name: 'Used in' })
    expect(within(section).getByText('Used in')).toBeTruthy()
    expect(within(section).getByText('3')).toBeTruthy()
    expect(within(section).getByText('Added to')).toBeTruthy()
    expect(within(section).getByText('Made into')).toBeTruthy()
    expect(within(section).getByRole('link', { name: /Launch/ }).getAttribute('href')).toBe('https://ship.estiva.app/project/launch')
    expect(within(section).getByRole('link', { name: /Keep the reading list short/ }).getAttribute('href')).toBe('https://ship.estiva.app/issue/i1')
    // A use its app gives no web address for is named, not linked.
    expect(within(section).getByText('Signals')).toBeTruthy()
    expect(within(section).queryByRole('link', { name: /Signals/ })).toBeNull()
    cleanup()
    render(<HighlightPanel {...props} readOnly={false} editor={e} highlight={marked} usedIn={[usedIn[2]!]} />)
    expect(within(screen.getByRole('region', { name: 'Used in' })).queryByText('Added to')).toBeNull()
    cleanup()
    render(<HighlightPanel {...props} readOnly={false} editor={e} highlight={marked} usedIn={[]} />)
    expect(screen.queryByRole('region', { name: 'Used in' })).toBeNull()
  })

  it('says a passage reworded since it was marked was edited since', () => {
    const e = page(['b1', 'We keep shared notes in the shared view.'])
    render(<HighlightPanel {...props} readOnly={false} editor={e} highlight={highlight([{ blocks: ['b1'], pin: PIN, quote: { start: 'private notes' } }])} />)
    expect(screen.getByText('Edited since marked.')).toBeTruthy()
  })

  it('counts two passages and moves to the other with Next', () => {
    const e = page(['b1', 'We keep private notes out.'], ['b2', 'The Desk comes first.'])
    render(
      <HighlightPanel
        {...props}
        readOnly={false}
        editor={e}
        highlight={highlight([
          { blocks: ['b1'], pin: PIN, quote: { start: 'private notes' } },
          { blocks: ['b2'], pin: PIN, quote: { start: 'Desk comes first' } },
        ])}
      />,
    )
    expect(screen.getByText('1 of 2')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByText('2 of 2')).toBeTruthy()
    expect(screen.getByText('Desk comes first')).toBeTruthy()
  })

  it('offers Sort as… on a Highlight not sorted yet, and not on one with a word', () => {
    const e = page(['b1', 'We keep private notes out.'])
    const { rerender } = render(<HighlightPanel {...props} readOnly={false} editor={e} highlight={highlight([{ blocks: ['b1'], pin: PIN }], null)} />)
    expect(screen.getByRole('button', { name: 'Sort as…' })).toBeTruthy()
    rerender(<HighlightPanel {...props} readOnly={false} editor={e} highlight={highlight([{ blocks: ['b1'], pin: PIN }], 'decision')} />)
    expect(screen.queryByRole('button', { name: 'Sort as…' })).toBeNull()
  })

  it('offers Delete where the page can be changed, and neither Delete nor Sort as… on an archived page', () => {
    const e = page(['b1', 'We keep private notes out.'])
    const onDelete = vi.fn()
    const { rerender } = render(<HighlightPanel {...props} onDelete={onDelete} readOnly={false} editor={e} highlight={highlight([{ blocks: ['b1'], pin: PIN }], null)} />)
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(onDelete).toHaveBeenCalledOnce()
    rerender(<HighlightPanel {...props} readOnly editor={e} highlight={highlight([{ blocks: ['b1'], pin: PIN }], null)} />)
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Sort as…' })).toBeNull()
  })
})
