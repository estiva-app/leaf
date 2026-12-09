/**
 * Another app's file opened by its `/o/<naddr>` address that no listing holds — a Ship issue whose project row was
 * never opened, or one reloaded on its own page (LEAF-13): read by its address, and opened as a page.
 */
import type { FolderContents, FolderSummary } from '@estiva-app/interop'
import type { PublishResult } from '@estiva-app/protocol'
import { ToastProvider } from '@estiva-app/ui'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { drawOnce } from './test/drawOnce'
import { shipIssue } from './pages/fixtures/shipFiles'

const ISSUE_NADDR = 'naddr1shipissue'
const issue = { ...shipIssue(), naddr: ISSUE_NADDR }

vi.mock('./relay/bridge', () => ({
  viewerPubkey: () => 'a'.repeat(64),
  query: async () => [],
  publish: async (): Promise<PublishResult> => ({ ok: true }) as PublishResult,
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

vi.mock('./document/save', async () => {
  const actual = await vi.importActual<typeof import('./document/save')>('./document/save')
  return {
    ...actual,
    readDocument: async (naddr: string) => {
      // A read the bridge gave up on: the server was still busy after the minute's wait (SHIPP-7).
      if (naddr === BUSY_NADDR && busyFor-- > 0) throw new Error('query failed: error: relay busy')
      if (naddr === BUSY_NADDR) return issue
      if (naddr === OFFLINE_NADDR) throw new TypeError('Failed to fetch')
      if (naddr === REFUSED_NADDR) throw new Error('query failed: restricted: not a member of this team')
      return naddr === ISSUE_NADDR ? issue : null
    },
  }
})
const BUSY_NADDR = 'naddr1busy'
const OFFLINE_NADDR = 'naddr1offline'
const REFUSED_NADDR = 'naddr1refused'
let busyFor = 0

const { App } = await import('./App')
const { FilePage } = await import('./pages/FilePage')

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

// Drawn once before any test's clock starts: `drawOnce` says why.
window.history.replaceState(null, '', `/o/${ISSUE_NADDR}`)
await drawOnce(async () => { const fresh = await import('./App'); return <fresh.App /> }, () => screen.getByRole('textbox', { name: 'Document' }))

afterEach(cleanup)

describe("a Ship issue's address in Leaf", () => {
  it('opens the issue as a page when no Folder lists it, as after a reload', async () => {
    window.history.replaceState(null, '', `/o/${ISSUE_NADDR}`)
    render(<App />)
    expect(await screen.findByRole('textbox', { name: 'Document' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Open in Ship' })).toBeTruthy()
    // Changed on purpose: the kit's NoAccessNotice words (ONE-5 step 1), where Leaf said "This could not be found, or you cannot read it.".
    expect(screen.queryByText("You can't open this page")).toBeNull()
  })

  it("opens an issue from its project's row as a page, though that read carries none of its actions", async () => {
    // As Leaf's tree holds an issue: from its project's read, with no actions, so nothing on it says Ship shares its text.
    render(<ToastProvider><FilePage file={{ ...issue, actions: [] }} loading={false} /></ToastProvider>)
    expect(await screen.findByRole('textbox', { name: 'Document' })).toBeTruthy()
  })

  it('says it cannot be found when the address reads nothing', async () => {
    window.history.replaceState(null, '', '/o/naddr1nothing')
    render(<App />)
    // Changed on purpose: the kit's NoAccessNotice words (ONE-5 step 1), where Leaf said "This could not be found, or you cannot read it.".
    expect(await screen.findByText("You can't open this page")).toBeTruthy()
  })

  it('says the server is busy, with Try again that opens the page, when its read gave up on a busy server', async () => {
    busyFor = 1
    window.history.replaceState(null, '', `/o/${BUSY_NADDR}`)
    render(<App />)
    expect(await screen.findByText('Server busy. Try again in a moment.')).toBeTruthy()
    expect(screen.queryByText("You can't open this page")).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('textbox', { name: 'Document' })).toBeTruthy()
  })

  it('says it could not load, never that it cannot be opened, when its read failed with no network', async () => {
    window.history.replaceState(null, '', `/o/${OFFLINE_NADDR}`)
    render(<App />)
    expect(await screen.findByText('Could not load. Try again in a moment.')).toBeTruthy()
    expect(screen.queryByText("You can't open this page")).toBeNull()
  })

  it('still says it cannot be opened, with no Try again, when the server refused the read for access', async () => {
    window.history.replaceState(null, '', `/o/${REFUSED_NADDR}`)
    render(<App />)
    expect(await screen.findByText("You can't open this page")).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })
})
