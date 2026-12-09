import { describe, it, expect, vi, afterEach, beforeAll, beforeEach } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import type { Editor } from '@tiptap/react'
import type { SignedEvent, UnsignedEvent } from '@estiva-app/protocol'
import { ToastProvider } from '@estiva-app/ui'

/*
  A page only a private team reads warns, in its Comments column's box, of a mention of someone outside the team, and
  still sends (PRI-12, as Peek's box since PRI-6). On the team's front, in an open team, or before its members are
  read, it says nothing.
*/

const ME = 'a'.repeat(64)
const OUTSIDER = 'c'.repeat(64)
const INSIDE = '05ed05b2-0687-4be9-a096-7ab21d79fad4'
const FRONT = '15ed05b2-0687-4be9-a096-7ab21d79fad4'
const OPEN = '25ed05b2-0687-4be9-a096-7ab21d79fad4'
const TOPIC = `30840:${ME}:11111111-1111-4111-8111-111111111111`

const relay = vi.hoisted(() => ({ events: [] as SignedEvent[], published: [] as UnsignedEvent[] }))
vi.mock('../relay/client', () => ({ relayClient: () => null }))
vi.mock('../relay/bridge', () => ({
  query: async () => relay.events,
  publish: async (event: UnsignedEvent) => {
    relay.published.push(event)
    return { ok: true }
  },
  changeWriter: { sign: async (event: UnsignedEvent) => ({ ...event, id: 'f'.repeat(64), sig: '' }), publish: async () => ({ ok: true }) },
  viewerPubkey: () => ME,
  relaySigner: () => null,
}))
vi.mock('../auth/nip44', () => ({ nip44: { encrypt: async (text: string) => `enc:${text}`, decrypt: async (text: string) => text.slice(4) } }))

const { CommentsColumn } = await import('./CommentsColumn')
const { TeamsReadContext } = await import('./readers')

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {}
  const rects = () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} }) as unknown as DOMRectList
  const empty = () => ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect
  for (const proto of [Element.prototype, Range.prototype] as { getClientRects?: unknown; getBoundingClientRect?: unknown }[]) {
    proto.getClientRects = rects
    proto.getBoundingClientRect = empty
  }
})
beforeEach(() => {
  relay.events = []
  relay.published = []
})
afterEach(() => {
  cleanup()
  localStorage.clear()
})

const TEAMS = [
  { id: INSIDE, name: 'Leadership', private: true, front: FRONT },
  { id: OPEN, name: 'QA' },
]
const MEMBERS = new Map([[INSIDE, [{ pubkey: ME }]]])

/** The column on a page stored in `folder`; `members` null while the teams' rosters are not read. */
function column(folder: string, members: ReadonlyMap<string, readonly { pubkey: string }[]> | null = MEMBERS) {
  return render(
    <ToastProvider>
      <TeamsReadContext.Provider value={{ teams: TEAMS, ...(members ? { members } : {}) }}>
        <CommentsColumn doc={{ address: TOPIC, folder }} addressable={false} editor={null} docBody={{ current: null }} draft={null} onDraft={() => {}} topic />
      </TeamsReadContext.Provider>
    </ToastProvider>,
  )
}

type EditorBox = HTMLElement & { editor: Editor }
const ready = async () => {
  const box = (await screen.findByRole('textbox', { name: 'Start a conversation…' })) as EditorBox
  await waitFor(() => expect(box.editor.isInitialized).toBe(true))
  return box
}
const mention = (box: EditorBox, pubkey: string, label: string) =>
  act(() => void box.editor.chain().focus('end').insertContent([{ type: 'mention', attrs: { id: label, label, pubkey } }, { type: 'text', text: ' look' }]).run())
const line = () => screen.queryByText(/won't see this\./)?.textContent ?? null

describe("a private team's inside", () => {
  it('warns of a mention of someone outside the team, not of a member, and the comment still goes out', async () => {
    column(INSIDE)
    const box = await ready()
    await mention(box, ME, 'Me')
    expect(line()).toBeNull()
    await mention(box, OUTSIDER, 'Juan Foley')
    expect(line()).toBe("Juan Foley isn't in Leadership and won't see this.")
    await act(async () => void box.editor.commands.keyboardShortcut('Enter'))
    await waitFor(() => expect(relay.published.filter((event) => event.kind === 1111)).toHaveLength(1))
    expect(relay.published.find((event) => event.kind === 1111)!.tags).toContainEqual(['p', OUTSIDER])
  })

  it('warns of nobody while the members are not read', async () => {
    column(INSIDE, null)
    const box = await ready()
    await mention(box, OUTSIDER, 'Juan Foley')
    expect(line()).toBeNull()
  })
})

describe('where the whole company reads', () => {
  it.each([
    ["a private team's front", FRONT],
    ['an open team', OPEN],
  ])('%s: no line', async (_, folder) => {
    column(folder)
    const box = await ready()
    await mention(box, OUTSIDER, 'Juan Foley')
    expect(line()).toBeNull()
  })
})
