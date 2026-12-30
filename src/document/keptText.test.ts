// @vitest-environment jsdom
/**
 * Words a tab closed on before they were saved are saved the next time Leaf opens on this device, from any page
 * (LFB-31). Each test closes one tab and opens another: every module is loaded afresh, and only what the browser keeps
 * is left. The relay is real up to its HTTP answer, and what is checked is the change it receives.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { withAddedApps } from '../test/addedApps'
import { BLOCK_DOCUMENT_FORMAT, KIND, buildDocument, publishableFromEditor, toEditorDocument, type BlockDocument, type EditorDocument, type SignedEvent, type UnsignedEvent } from '@estiva-app/protocol'
import { buildManifest } from '../manifest'
import { relayAnswer, timesAnswer } from '../test/listRead'

const ME = 'a'.repeat(64)
const session = vi.hoisted(() => ({ signs: 0 }))
vi.mock('../config', () => ({
  ID_CONFIG: { base: 'https://id.estiva.app', clientId: 'estiva-leaf' },
  APP_TITLE: 'Leaf',
  RELAY_URL: 'https://estiva.estiva.app',
}))
vi.mock('../auth/estivaId', () => ({
  heldToken: () => ({ accessToken: 'at', pubkey: 'a'.repeat(64), expiresAt: Date.now() + 3_600_000 }),
  renew: vi.fn(),
  sessionEnded: () => null,
}))
// Signed here, not on the device: only what is sent and the relay's answer are under test.
vi.mock('../auth/deviceKeys', () => ({
  bindLegacySign: () => {},
  signOnDevice: async (event: UnsignedEvent) => ({ ...event, id: `5${String(++session.signs).padStart(63, '0')}`, sig: 's'.repeat(128) }),
}))

// Loaded with the file, where no test's time runs: on a busy machine the first load outlasts a test's five seconds.
import '../auth/heldTyping'
import './keptText'
import './save'

const FOLDER = '05ed05b2-0687-4be9-a096-7ab21d79fad4'
const PAGE = '00000000-0000-4000-8000-000000000041'
const ADDRESS = `${KIND.DOCUMENT}:${ME}:${PAGE}`
const text = (...blocks: [string, string][]) =>
  JSON.stringify({ type: 'doc', content: blocks.map(([id, words]) => ({ type: 'paragraph', id, content: [{ type: 'text', text: words }] })) })
const tag = (event: { tags: string[][] }, name: string) => event.tags.find((t) => t[0] === name)?.[1]
/** A saved text as the editor holds it. */
const asTyped = (value: string) => JSON.stringify(toEditorDocument(JSON.parse(value) as BlockDocument))
const codec = { read: (value: string) => JSON.parse(value), write: (doc: unknown) => publishableFromEditor(doc as EditorDocument) }

let next = 0
let events: SignedEvent[] = []
let sent: SignedEvent[] = []
const signed = (event: UnsignedEvent): SignedEvent => ({ ...event, id: String(++next).padStart(64, '0'), sig: '' }) as SignedEvent
/** A change already on the relay. */
function change(field: string, value: string, prev?: string): SignedEvent {
  const event = signed({
    kind: 1851,
    pubkey: ME,
    created_at: 1_760_000_100 + next,
    tags: [['a', ADDRESS], ['O', PAGE], ['field', field], ['value', value], ['h', FOLDER], ...(field === 'description' ? [['content-format', BLOCK_DOCUMENT_FORMAT]] : []), ...(prev ? [['prev', prev]] : [])],
    content: '',
  })
  events.push(event)
  return event
}
const newestText = () => events.filter((e) => e.kind === 1851 && tag(e, 'field') === 'description').at(-1)

/** What the device keeps of words typed: whose copy of what they read it holds (`deviceCopy.ts`) and when files changed (`timesCopy.ts`) are not that. */
const NOT_WORDS = ['leaf-device-copy-owner', 'leaf.timesCopy', 'leaf.caughtUpAt', 'leaf.relaySpeaksNip77']
const wordsHere = () => Object.keys(localStorage).filter((key) => !NOT_WORDS.includes(key))

beforeEach(() => {
  localStorage.clear()
  window.history.replaceState(null, '', '/')
  next = 0
  sent = []
  events = [signed(buildDocument(ME, 1_760_000_000_000, { fileId: PAGE, title: 'Plan', channelUuid: FOLDER })), ...withAddedApps([signed(buildManifest(ME, 1_700_000_000_000))])]
  // The relay keeps the text in order: a change that does not follow the newest is refused, naming it (SPEC §6.2).
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: { method: string; body?: string }) => {
    if (init.method === 'GET') return new Response(JSON.stringify({ file_list: { fields: ['newest', 'times'] } }), { status: 200 })
    if (url.endsWith('/events')) {
      const event = JSON.parse(init.body!) as SignedEvent
      sent.push(event)
      const current = newestText()?.id ?? events[0].id
      if (tag(event, 'prev') !== current) return new Response(JSON.stringify({ accepted: false, message: `conflict: description follows ${current}` }), { status: 200 })
      events.push(event)
      return new Response(JSON.stringify({ accepted: true, event_id: event.id, message: '' }), { status: 200 })
    }
    const filters = JSON.parse(init.body ?? '[]') as Record<string, unknown>[]
    const body = filters.every((f) => f.fields === 'times') ? { times: timesAnswer(events, filters) } : { events: relayAnswer(events, filters) }
    return new Response(JSON.stringify(body), { status: 200 })
  }))
})
afterEach(() => vi.unstubAllGlobals())

/** A tab opened anew by `person`. */
async function tab(person = ME) {
  vi.resetModules()
  const held = await import('../auth/heldTyping')
  held.holdTypingFor(person)
  return { held, ...(await import('./keptText')), ...(await import('./save')) }
}

/** A tab that opened the page, where `typed` was written over `from`, and closed before it was saved. */
async function closedOn(typed: string, from: string) {
  const { addrToNaddr } = await import('@estiva-app/protocol')
  const first = await tab()
  expect(await first.readDocument(addrToNaddr(ADDRESS))).not.toBeNull()
  first.keptTexts(codec).keep(first.textHoldKey(ADDRESS), { doc: asTyped(typed), from })
}

/** The browser's locks: one holder at a time for each name, the next in line once it lets go. */
function browserLocks() {
  const open = new Map<string, Promise<void>>()
  vi.stubGlobal('navigator', {
    ...navigator,
    locks: {
      request: async (name: string, held: () => Promise<void> | void) => {
        while (open.has(name)) await open.get(name)
        const done = Promise.resolve(held()).then(() => void open.delete(name))
        open.set(name, done)
        await done
      },
      query: async () => ({ held: [...open.keys()].map((name) => ({ name })) }),
    },
  })
}

it('are saved as Leaf opens, after the change they were typed over, and are then gone from the device', async () => {
  const before = change('description', text(['p1', 'First line']))
  await closedOn(text(['p1', 'First line and more']), tag(before, 'value')!)
  expect(sent).toEqual([])
  await (await tab()).sendKeptTexts()
  expect(sent.map((e) => [e.kind, tag(e, 'a'), tag(e, 'field'), tag(e, 'prev')])).toEqual([[1851, ADDRESS, 'description', before.id]])
  expect(tag(sent[0], 'value')).toContain('First line and more')
  expect(wordsHere()).toEqual([])
})

it('keep what somebody else wrote on the page meanwhile', async () => {
  const before = change('description', text(['p1', 'First line']))
  await closedOn(text(['p1', 'First line and more']), tag(before, 'value')!)
  change('description', text(['p1', 'First line'], ['p2', 'Written by them']), before.id)
  await (await tab()).sendKeptTexts()
  const now = tag(newestText()!, 'value')
  expect(now).toContain('First line and more')
  expect(now).toContain('Written by them')
  expect(wordsHere()).toEqual([])
})

it('stay on the device, and replace nothing, when somebody else changed the same block', async () => {
  const before = change('description', text(['p1', 'First line']))
  await closedOn(text(['p1', 'Mine']), tag(before, 'value')!)
  change('description', text(['p1', 'Theirs']), before.id)
  await (await tab()).sendKeptTexts()
  expect(tag(newestText()!, 'value')).toContain('Theirs')
  expect(tag(newestText()!, 'value')).not.toContain('Mine')
  expect(wordsHere()).toHaveLength(1)
})

it('are not sent twice when the save had reached the relay after all', async () => {
  const before = change('description', text(['p1', 'First line']))
  const typed = text(['p1', 'First line and more'])
  await closedOn(typed, tag(before, 'value')!)
  change('description', codec.write(JSON.parse(asTyped(typed))).value, before.id)
  await (await tab()).sendKeptTexts()
  expect(sent).toEqual([])
  expect(wordsHere()).toEqual([])
})

/** A tab that sent the save of `typed`, which landed, and closed before the answer; then `later` was typed, if any. */
async function closedOnALandedSave(typed: string, from: string, later?: string) {
  const { addrToNaddr } = await import('@estiva-app/protocol')
  const first = await tab()
  const file = (await first.readDocument(addrToNaddr(ADDRESS)))!
  const store = first.keptTexts(codec)
  const key = first.textHoldKey(ADDRESS)
  store.keep(key, { doc: asTyped(typed), from })
  const value = codec.write(JSON.parse(asTyped(typed))).value
  expect(await first.saveText(file, { content: value, format: BLOCK_DOCUMENT_FORMAT }, { content: from, format: BLOCK_DOCUMENT_FORMAT })).toMatchObject({ ok: true })
  // Never heard, so never let go of.
  if (later) store.keep(key, { doc: asTyped(later), from })
  sent = []
}

it('deleted by someone after that save landed stay deleted', async () => {
  const from = tag(change('description', text(['p1', 'First line'])), 'value')!
  await closedOnALandedSave(text(['p1', 'First line'], ['p2', 'A secret']), from)
  change('description', text(['p1', 'First line']), newestText()!.id)
  await (await tab()).sendKeptTexts()
  expect(sent).toEqual([])
  expect(tag(newestText()!, 'value')).not.toContain('A secret')
  expect(wordsHere()).toEqual([])
})

it('typed after a save that landed are saved onto it, not asked about', async () => {
  const from = tag(change('description', text(['p1', 'First line'])), 'value')!
  await closedOnALandedSave(text(['p1', 'First line'], ['p2', 'One']), from, text(['p1', 'First line'], ['p2', 'One two']))
  await (await tab()).sendKeptTexts()
  expect(tag(newestText()!, 'value')).toContain('One two')
  expect(wordsHere()).toEqual([])
})

it('go from the device once the page is no longer theirs to read', async () => {
  const before = change('description', text(['p1', 'First line']))
  await closedOn(text(['p1', 'First line and more']), tag(before, 'value')!)
  events = events.filter((e) => e.kind !== KIND.DOCUMENT && e.kind !== 1851)
  await (await tab()).sendKeptTexts()
  expect(wordsHere()).toEqual([])
})

it('are not sent to a page archived since, and stay for when it is unarchived', async () => {
  const before = change('description', text(['p1', 'First line']))
  await closedOn(text(['p1', 'First line and more']), tag(before, 'value')!)
  change('archived', 'true')
  await (await tab()).sendKeptTexts()
  expect(sent).toEqual([])
  expect(wordsHere()).toHaveLength(1)
})

it('are left to the page’s own editor when Leaf opens on that page', async () => {
  const before = change('description', text(['p1', 'First line']))
  await closedOn(text(['p1', 'First line and more']), tag(before, 'value')!)
  window.history.replaceState(null, '', `/document/plan-${PAGE}`)
  const opened = await tab()
  await opened.sendKeptTexts()
  expect(sent).toEqual([])
  expect(opened.keptTexts(codec).read(opened.textHoldKey(ADDRESS))?.from).toBe(tag(before, 'value'))
})

it('are left alone while the tab they are typed in is still open', async () => {
  const before = change('description', text(['p1', 'First line']))
  browserLocks()
  await closedOn(text(['p1', 'First line and mo']), tag(before, 'value')!)
  const other = await tab()
  await other.sendKeptTexts()
  expect(sent).toEqual([])
  expect(other.keptTexts(codec).read(other.textHoldKey(ADDRESS))).toBeUndefined()
  window.dispatchEvent(new Event('pagehide'))
  await Promise.resolve()
  await (await tab()).sendKeptTexts()
  expect(tag(newestText()!, 'value')).toContain('First line and mo')
})

it('of a tab opened after this one are left to that tab, and given back here once it closes', async () => {
  const before = change('description', text(['p1', 'First line']))
  const from = tag(before, 'value')!
  browserLocks()
  const here = await tab()
  await here.noteOpenTabs()
  const store = here.keptTexts(codec)
  const key = here.textHoldKey(ADDRESS)
  await closedOn(text(['p1', 'First line and mo']), from)
  // The browser tells every other tab what one of them kept.
  window.dispatchEvent(new StorageEvent('storage', { key: wordsHere()[0], newValue: 'kept' }))
  expect(store.read(key)).toBeUndefined()
  window.dispatchEvent(new Event('pagehide'))
  await vi.waitFor(() => expect(store.read(key)?.doc ?? '').toContain('First line and mo'))
})

it('typed on a page saved before blocks are added after what somebody else wrote there meanwhile', async () => {
  const before = change('description', 'First line')
  before.tags = before.tags.filter(([name]) => name !== 'content-format')
  await closedOn(text(['p1', 'First line'], ['p2', 'Mine']), 'First line')
  change('description', text(['p3', 'First line'], ['p4', 'Theirs']), before.id)
  await (await tab()).sendKeptTexts()
  const now = JSON.parse(tag(newestText()!, 'value')!) as { content: { content: { text: string }[] }[] }
  expect(now.content.map((block) => block.content[0].text)).toEqual(['First line', 'Theirs', 'Mine'])
  expect(wordsHere()).toEqual([])
})

it('deleted by someone stay deleted when the first tries to save what was typed after them fail', async () => {
  const before = change('description', text(['p1', 'First line']))
  const from = tag(before, 'value')!
  const relay = globalThis.fetch
  let answers: 'all' | 'none' | 'lost' | 'unread' = 'none'
  vi.stubGlobal('fetch', async (url: string, init: { method: string; body?: string }) => {
    // Whether the last save landed cannot be asked.
    if (answers === 'unread' && init.body?.includes('"ids"')) return new Response('no', { status: 400 })
    if (answers === 'lost' && url.endsWith('/events')) return new Response(JSON.stringify({ accepted: false, message: 'error: try again' }), { status: 200 })
    const answer = await relay(url, init)
    return answers === 'none' && url.endsWith('/events') ? new Promise<Response>(() => {}) : answer
  })
  await closedOn(text(['p1', 'First line'], ['p2', 'One']), from)
  void (await tab()).sendKeptTexts()
  await vi.waitFor(() => expect(sent).toHaveLength(1))
  change('description', text(['p1', 'First line']), newestText()!.id)
  // Opened again: the same text with more typed after it, saved twice in one tab.
  const { addrToNaddr } = await import('@estiva-app/protocol')
  const here = await tab()
  const file = (await here.readDocument(addrToNaddr(ADDRESS)))!
  here.keptTexts(codec).read(here.textHoldKey(ADDRESS))
  const typed = { content: text(['p1', 'First line'], ['p2', 'One'], ['p3', 'Two']), format: BLOCK_DOCUMENT_FORMAT }
  const typedOver = { content: from, format: BLOCK_DOCUMENT_FORMAT }
  answers = 'unread'
  expect((await here.saveText(file, typed, typedOver)).ok).toBe(false)
  expect(sent).toHaveLength(1)
  answers = 'lost'
  expect((await here.saveText(file, typed, typedOver)).ok).toBe(false)
  answers = 'all'
  expect((await here.saveText(file, typed, typedOver)).ok).toBe(true)
  expect(tag(newestText()!, 'value')).toContain('Two')
  expect(tag(newestText()!, 'value')).not.toContain('One')
})

it('deleted by someone stay deleted after two saves in a row landed with nobody there to hear it', async () => {
  const before = change('description', text(['p1', 'First line']))
  const from = tag(before, 'value')!
  const relay = globalThis.fetch
  let heard = true
  vi.stubGlobal('fetch', async (url: string, init: { method: string; body?: string }) => {
    const answer = await relay(url, init)
    if (!heard && url.endsWith('/events')) return new Promise<Response>(() => {})
    return answer
  })
  await closedOn(text(['p1', 'First line'], ['p2', 'One']), from)
  heard = false
  void (await tab()).sendKeptTexts()
  await vi.waitFor(() => expect(sent).toHaveLength(1))
  // That tab closed too, with more typed over the same text.
  const key = wordsHere()[0]
  const entry = JSON.parse(localStorage.getItem(key)!) as { text: string }
  const more = text(['p1', 'First line'], ['p2', 'One'], ['p3', 'Two'])
  localStorage.setItem(key, JSON.stringify({ ...entry, text: JSON.stringify({ ...JSON.parse(entry.text), value: more, doc: asTyped(more) }) }))
  void (await tab()).sendKeptTexts()
  await vi.waitFor(() => expect(sent).toHaveLength(2))
  expect(tag(newestText()!, 'value')).toContain('Two')
  heard = true
  change('description', text(['p1', 'First line']), newestText()!.id)
  await (await tab()).sendKeptTexts()
  expect(sent).toHaveLength(2)
  expect(tag(newestText()!, 'value')).not.toContain('Two')
  expect(wordsHere()).toEqual([])
})

it('stay kept when their page is left unsaved and opened again in the same tab, and that tab then closes', async () => {
  const before = change('description', text(['p1', 'First line']))
  const from = tag(before, 'value')!
  await closedOn(text(['p1', 'First line']), from)
  localStorage.clear()
  const same = await tab()
  const store = same.keptTexts(codec)
  const key = same.textHoldKey(ADDRESS)
  store.keep(key, { doc: asTyped(text(['p1', 'First line and more'])), from })
  // Its save starts again as the page opens, which keeps it again.
  store.keep(key, store.read(key)!)
  await (await tab()).sendKeptTexts()
  expect(tag(newestText()!, 'value')).toContain('First line and more')
})

it('outlive another tab of the same page saving its own', async () => {
  const before = change('description', text(['p1', 'First line']))
  const from = tag(before, 'value')!
  await closedOn(text(['p1', 'First line and more']), from)
  // A second tab of the page, open all along, keeps its own words as its save starts and lets go of them once saved.
  const other = await tab()
  const key = other.textHoldKey(ADDRESS)
  other.keptTexts(codec).keep(key, { doc: asTyped(text(['p1', 'First line'], ['p2', 'From the other tab'])), from })
  other.keptTexts(codec).release(key)
  await (await tab()).sendKeptTexts()
  expect(tag(newestText()!, 'value')).toContain('First line and more')
})

it('of one page that cannot be read do not hold back another page’s', async () => {
  const before = change('description', text(['p1', 'First line']))
  const first = await tab()
  first.keptTexts(codec).keep(first.textHoldKey('not an address'), { doc: asTyped(text(['p1', 'Lost'])), from: '' })
  await closedOn(text(['p1', 'First line and more']), tag(before, 'value')!)
  await (await tab()).sendKeptTexts()
  expect(tag(newestText()!, 'value')).toContain('First line and more')
})

it('are never saved as somebody else who signs in next on this device', async () => {
  const before = change('description', text(['p1', 'First line']))
  await closedOn(text(['p1', 'First line and more']), tag(before, 'value')!)
  await (await tab('c'.repeat(64))).sendKeptTexts()
  expect(sent).toEqual([])
  expect(wordsHere()).toEqual([])
})

it('do not come back onto the device after a sign-out, in this tab or another that has not heard of it', async () => {
  const { held, keptTexts, textHoldKey } = await tab()
  held.forgetHeldTyping()
  localStorage.setItem(held.SIGNED_OUT_KEY, String(Date.now()))
  keptTexts(codec).keep(textHoldKey(ADDRESS), { doc: asTyped(text(['p1', 'Secret'])), from: '' })
  expect(wordsHere()).toEqual([held.SIGNED_OUT_KEY])
})
