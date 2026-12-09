/**
 * KIN-5 — Leaf's ⌘K on an open page, as the frame mounts it: Ctrl+K opens the box, a sentence asks the browser's
 * model about the page (its text and every comment, resolved ones marked), and the answer becomes a comment draft
 * or a block in the page (Miky, KIN-5 kickoff). The box's own behaviour is `@estiva-app/launcher`'s and tested there.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { relayAnswer } from '../test/listRead'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { Editor } from '@tiptap/react'
import { BODY_SLOT, type ForeignObject } from '@estiva-app/interop'
import { blockIds, descriptionTextToBlockDocument, serializeBlockDocument, type SignedEvent, type UnsignedEvent } from '@estiva-app/protocol'
import { AppShell, ToastProvider } from '@estiva-app/ui'
import { useKeptLauncher } from '@estiva-app/launcher'
import { drawOnce } from '../test/drawOnce'

const ME = 'a'.repeat(64)
const publish = vi.hoisted(() => vi.fn<(event: UnsignedEvent) => Promise<{ ok: boolean }>>(async () => ({ ok: true })))
const relay = vi.hoisted(() => ({ events: [] as SignedEvent[] }))
const matches = (e: SignedEvent, f: Record<string, unknown>) =>
  (!f.kinds || (f.kinds as number[]).includes(e.kind)) &&
  Object.entries(f).every(([k, v]) => !k.startsWith('#') || e.tags.some((t) => t[0] === k.slice(1) && (v as string[]).includes(t[1])))
vi.mock('../relay/client', () => ({ relayClient: () => ({ watchFolders: () => ({ stop: () => {} }), watch: () => ({ stop: () => {} }) }) }))
vi.mock('../relay/bridge', () => ({
  query: vi.fn(async (filters: Record<string, unknown>[]) => relayAnswer(relay.events, filters, matches)),
  queryWithMatches: vi.fn(async () => ({ events: [], matches: {} })),
  publish,
  // A page's save is written in order (ALL-8): signed, then sent as `publish` sends one.
  changeWriter: {
    sign: async (event: UnsignedEvent) => ({ ...event, id: String(relay.events.length + 1).padStart(64, '0'), sig: '' }),
    publish: async (event: SignedEvent) => ({ ...(await publish(event)), eventId: event.id }),
  },
  viewerPubkey: () => ME,
}))

import { FilePage } from '../pages/FilePage'
import { noteRead } from '../document/save'
import { LeafLauncher } from './LeafLauncher'
import { captureOpenPage } from './openPage'

/*
  The browser's on-device model (Chrome's Prompt API), as `onDeviceModel` finds it: ready, and answering with what
  the test says. The instruction it was given is kept, so a test reads what the model was told about the page.
*/
const model = vi.hoisted(() => ({ answer: '', told: [] as string[] }))
beforeAll(() => {
  const session = {
    prompt: async (instruction: string) => {
      model.told.push(instruction)
      return model.answer
    },
    destroy: () => {},
  }
  Object.defineProperty(globalThis, 'LanguageModel', {
    configurable: true,
    value: { availability: async () => 'available', create: async () => session, params: async () => ({}) },
  })
  /* jsdom implements neither `getClientRects` nor `getBoundingClientRect` on text nodes, and ProseMirror calls them on every change. */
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
  publish.mockClear()
  model.told = []
  localStorage.clear()
})

const FOLDER = '05ed05b2-0687-4be9-a096-7ab21d79fad4'
const RAVI = 'b'.repeat(64)
const KATERINA = 'c'.repeat(64)
const ADDRESS = `30842:${ME}:11111111-1111-4111-8111-111111111111`
const BODY = descriptionTextToBlockDocument('# Launch plan\n\nLaunch date: to be confirmed.\n\nThe FAQ ships with the launch.')
const [, DATE, FAQ] = blockIds(BODY)

let n = 0
const comment = (by: string, tags: string[][], content: string): SignedEvent => {
  n += 1
  const tagged = [['A', ADDRESS], ['K', '30842'], ['P', ME], ['a', ADDRESS], ['k', '30842'], ['p', ME], ...tags, ['h', FOLDER]]
  return { id: n.toString(16).padStart(64, '0'), pubkey: by, created_at: 1_760_000_000 + n, kind: 1111, tags: tagged, content, sig: '' }
}
const profile = (pubkey: string, name: string): SignedEvent => ({ id: `${pubkey.slice(0, 63)}1`, pubkey, created_at: 1_760_000_000, kind: 0, tags: [], content: JSON.stringify({ name }), sig: '' })
const resolution = (target: SignedEvent): SignedEvent => ({ id: 'e'.repeat(64), pubkey: KATERINA, created_at: 1_760_000_200, kind: 9101, tags: [['h', FOLDER], ['e', target.id], ['t', 'resolution'], ['action', 'resolved']], content: '', sig: '' })

const ON_FAQ = comment(RAVI, [['block', FAQ]], 'Who writes the FAQ?')
const MOVED = comment(KATERINA, [], 'The launch date moved to Friday.')
const page = { kind: 30842, eventId: 'e', widget: 'card', meta: [], actions: [], address: ADDRESS, folder: FOLDER, slots: { title: { value: 'Launch plan' }, [BODY_SLOT]: { value: serializeBlockDocument(BODY), format: 'blocks' } } } as unknown as ForeignObject

/** The page in Leaf's frame, whose search and Ctrl+K open the box, as App holds them. */
function Frame() {
  const kept = useKeptLauncher(captureOpenPage, (box) => <LeafLauncher {...box} />)
  return (
    <ToastProvider>
      <AppShell nav={null} onSearch={kept.toggle} searchPlaceholder="Search Leaf...">
        <FilePage file={page} loading={false} />
      </AppShell>
      {kept.launcher}
    </ToastProvider>
  )
}

// Drawn once before any test's clock starts: `drawOnce` says why.
relay.events = [ON_FAQ]
await drawOnce(async () => {
  const fresh = await import('../pages/FilePage')
  return <ToastProvider><fresh.FilePage file={page} loading={false} /></ToastProvider>
}, () => screen.getByText('Who writes the FAQ?'))
relay.events = []

type EditorBox = HTMLElement & { editor: Editor }
const editor = () => (screen.getByRole('textbox', { name: 'Document' }) as EditorBox).editor
const field = () => document.querySelector<HTMLTextAreaElement | HTMLInputElement>('[data-command-palette-field]')
const option = (title: string) => screen.queryAllByRole('option').find((o) => o.textContent?.includes(title))

/**
 * Open the page with its two comments read, press Ctrl+K, and ask; resolves once the answer's actions show. `before`
 * runs on the drawn page first: writing in it, or starting a comment.
 */
async function ask(sentence: string, answer: string, before?: () => void | Promise<void>) {
  relay.events = [profile(RAVI, 'Ravi Mehta'), profile(KATERINA, 'Katerina Novak'), ON_FAQ, MOVED, resolution(MOVED)]
  model.answer = answer
  // As a page opened by its address is held (`readDocument`): its save follows the change holding the text it shows.
  noteRead(page)
  render(<Frame />)
  await waitFor(() => expect(editor()?.isInitialized).toBe(true))
  await screen.findByText('Who writes the FAQ?')
  await waitFor(() => expect(document.body.textContent).toContain('Katerina Novak'))
  await before?.()
  act(() => void fireEvent.keyDown(document, { key: 'k', ctrlKey: true }))
  await waitFor(() => expect(field()).toBeTruthy())
  fireEvent.change(field()!, { target: { value: sentence } })
  fireEvent.keyDown(field()!, { key: 'Enter' })
  await waitFor(() => expect(option('Insert into the page')).toBeTruthy())
}

describe("Leaf's ⌘K about the open page (KIN-5)", () => {
  it('tells the model the page by its title, its text, and every comment on it with who wrote it, the resolved one marked', async () => {
    await ask('what is still open on this page', 'The launch date is not confirmed [1].')

    expect(model.told).toHaveLength(1)
    const told = model.told[0]
    // What Leaf hands over, line by line; the words around them are the package's (its own tests hold them).
    const line = (words: string) => told.split('\n').find((l) => l.includes(words)) ?? ''
    expect(told).toContain('Launch plan')
    expect(line('Launch date: to be confirmed.')).not.toContain('Comment')
    expect(line('The FAQ ships with the launch.')).not.toContain('Comment')
    expect(line('Who writes the FAQ?')).toContain('Ravi Mehta')
    expect(line('Who writes the FAQ?')).not.toContain('resolved')
    expect(line('The launch date moved to Friday.')).toContain('Katerina Novak')
    expect(line('The launch date moved to Friday.')).toContain('resolved')
  })

  it('Insert into the page puts the answer under the passage it cites first, as a block the page saves', async () => {
    await ask('what is still open on this page', 'The launch date is not confirmed [2].')

    fireEvent.click(option('Insert into the page')!)

    await waitFor(() => expect(field()).toBeNull())
    const texts: string[] = []
    editor().state.doc.forEach((node) => void texts.push(node.textContent))
    expect(texts).toEqual(['Launch plan', 'Launch date: to be confirmed.', 'The launch date is not confirmed.', 'The FAQ ships with the launch.'])
    expect(texts.indexOf('The launch date is not confirmed.')).toBe(blockIds(BODY).indexOf(DATE) + 1)
    // Saved at once, as typing is when the editor is left: the page's text change (kind 1851) carries the answer.
    await waitFor(() => {
      const change = publish.mock.calls.map(([event]) => event).find((event) => event.kind === 1851 && event.tags.some((t) => t[0] === 'field' && t[1] === 'description'))
      expect(JSON.stringify(change?.tags)).toContain('The launch date is not confirmed.')
    })
  })

  it('Insert into the page puts the answer where you were writing when you pressed ⌘K, not by the passage it cites', async () => {
    await ask('what is still open on this page', 'The launch date is not confirmed [2].', () => {
      // The cursor in the FAQ paragraph, the editor focused: someone writing there.
      let at = 0
      editor().state.doc.forEach((node, offset) => {
        if (node.attrs.blockId === FAQ) at = offset + 2
      })
      act(() => void editor().chain().focus().setTextSelection(at).run())
      // jsdom does not focus a contenteditable; the browser does, and tells the editor so.
      act(() => void fireEvent.focus(editor().view.dom))
    })

    fireEvent.click(option('Insert into the page')!)

    await waitFor(() => expect(field()).toBeNull())
    const texts: string[] = []
    editor().state.doc.forEach((node) => void texts.push(node.textContent))
    expect(texts).toEqual(['Launch plan', 'Launch date: to be confirmed.', 'The FAQ ships with the launch.', 'The launch date is not confirmed.'])
  })

  it('Draft a comment keeps the words of a comment you had already started, and puts the answer after them', async () => {
    await ask('who asked about the FAQ', 'Ravi asked who writes it [4].', () => {
      const box = screen.getByRole('textbox', { name: /comment/i }) as EditorBox
      act(() => void box.editor.chain().focus().insertContent('My own start.').run())
    })

    fireEvent.click(option('Draft a comment')!)

    await waitFor(() => expect(screen.getByRole('textbox', { name: /comment/i }).textContent).toContain('Ravi asked who writes it.'))
    expect(screen.getByRole('textbox', { name: /comment/i }).textContent).toContain('My own start.')
    // It stays where it was started (the whole document): no block is marked as the draft's.
    expect(editor().view.dom.querySelector('[data-comment-id="draft"]')).toBeNull()
  })

  it('Draft a comment puts the answer in a new comment on the block it cites, unsent', async () => {
    // [1]–[3] are the page's passages, [4] Ravi's comment on the FAQ paragraph: the draft goes on that paragraph.
    await ask('who asked about the FAQ', 'Ravi asked who writes it [4].')
    expect(model.told[0]).toContain('[4] Comment by Ravi Mehta: Who writes the FAQ?')

    fireEvent.click(option('Draft a comment')!)

    await waitFor(() => expect(screen.getByRole('textbox', { name: /comment/i }).textContent).toContain('Ravi asked who writes it.'))
    // The page marks the paragraph the draft is on, as it does for a comment you start from a block's handle.
    expect(editor().view.dom.querySelector('[data-comment-id="draft"]')?.textContent).toBe('The FAQ ships with the launch.')
    expect(publish.mock.calls.filter(([event]) => event.kind === 1111)).toHaveLength(0)
  })
})

describe("the apps Leaf's ⌘K lists (KIN-11)", () => {
  it('lists Ship, whose Create issue and Create project Leaf makes, and not Peek, which offers nothing Leaf can make', async () => {
    const { APPS } = await import('./LeafLauncher')

    expect(APPS.map((app) => app.id).sort()).toEqual(['leaf', 'ship'])
  })
})
