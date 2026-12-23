// @vitest-environment jsdom
/**
 * The copy on the device of what the relay told Leaf (LEAFO-4): every answer is kept for the person signed in, and
 * nothing of it outlives their Leaf sign-in, however that ends. Leaf's own sign-in, boot and reader run here, over a
 * device whose storage each test looks into; only the network and the signer on the device are played.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { memorySnapshotStorage } from '@estiva-app/platform'

vi.mock('../config', () => ({
  ID_CONFIG: { base: 'https://id.estiva.app', clientId: 'estiva-leaf' },
  APP_TITLE: 'Leaf',
  RELAY_URL: 'https://estiva.estiva.app',
}))
const device = vi.hoisted(() => ({ decrypts: 0, answers: Promise.resolve() }))
vi.mock('../auth/deviceKeys', () => ({
  bindLegacySign: () => {},
  signOnDevice: async (event: object, _token: string, pubkey: string) => ({ ...event, pubkey, id: 'e'.repeat(64), sig: 's'.repeat(128) }),
  decryptOnDevice: async (ciphertext: string) => {
    device.decrypts += 1
    await device.answers
    return `read ${ciphertext}`
  },
  encryptOnDevice: async (plaintext: string) => `sealed ${plaintext}`,
}))

// Loaded with the file, where no test's time runs; each page below evaluates them again, in milliseconds.
import '../auth/boot'
import './bridge'

const QA1 = 'a'.repeat(64)
const QA2 = 'b'.repeat(64)
const TOKEN = 'leaf.estiva-id.token'
const PAGE = { id: '1'.repeat(64), kind: 30842, pubkey: QA1, created_at: 1_790_000_000, tags: [['d', 'salaries']], content: 'Salaries 2027', sig: '0'.repeat(128) }
const PAGES = { kinds: [30842], authors: [QA1] }

let disk: ReturnType<typeof memorySnapshotStorage>
/** The relay's answer to each read, and Estiva ID's to a renewal. */
let answer: () => Promise<Response>
let renewal: () => Response

const signIn = (pubkey: string, expiresIn = 3_600_000) =>
  localStorage.setItem(TOKEN, JSON.stringify({ accessToken: `token of ${pubkey[0]}`, refreshToken: 'refresh', pubkey, expiresAt: Date.now() + expiresIn }))
/** Past the idle moment an answer is kept in, and the copy's save after it. */
const saved = () => vi.advanceTimersByTimeAsync(3_000)
const onDisk = () => JSON.stringify([...disk.records.values()])

/** A tab of Leaf opened on this device. */
async function openTab() {
  vi.resetModules()
  const copy = await import('./deviceCopy')
  copy.resetDeviceCopyForTests(disk)
  return { copy, bridge: await import('./bridge'), signInCode: await import('../auth/estivaId'), boot: await import('../auth/boot'), nip44: (await import('../auth/nip44')).nip44 }
}
/** A tab of Leaf, signed in as QA-1, that has read a page and kept it. */
async function tabWithAPage() {
  signIn(QA1)
  const tab = await openTab()
  const read = tab.bridge.query([PAGES])
  await saved()
  await read
  expect(onDisk()).toContain('Salaries 2027')
  return tab
}

beforeEach(() => {
  vi.useFakeTimers()
  window.history.replaceState({}, '', '/')
  disk = memorySnapshotStorage()
  device.decrypts = 0
  device.answers = Promise.resolve()
  answer = async () => new Response(JSON.stringify([PAGE]))
  renewal = () => new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 })
  vi.stubGlobal('fetch', vi.fn(async (url: string) => (new URL(url).origin === 'https://id.estiva.app' ? renewal() : answer())))
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  localStorage.clear()
  sessionStorage.clear()
})

it('what the relay answered is there when Leaf is opened again as the same person, and the open says a copy was kept', async () => {
  await tabWithAPage()
  const { bridge, copy } = await openTab()
  expect(bridge.viewerPubkey()).toBe(QA1)
  await vi.advanceTimersByTimeAsync(0)
  expect((await copy.readFromCopy([PAGES]))?.map((event) => event.content)).toEqual(['Salaries 2027'])
  expect(copy.copyKeptAtOpen()).toBe(true)
})

it('an answer that arrives late does not bring back a page a newer one left out', async () => {
  signIn(QA1)
  const { bridge, copy } = await openTab()
  const list = (...pages: string[]) => ({ kinds: [30842], '#d': pages, fields: 'newest' })
  let land = () => {}
  answer = () => new Promise((resolve) => (land = () => resolve(new Response(JSON.stringify([PAGE, { ...PAGE, id: '2'.repeat(64), tags: [['d', 'gone']] }])))))
  const late = bridge.query([list('salaries', 'gone')])
  await vi.advanceTimersByTimeAsync(1_000)
  answer = async () => new Response('[]')
  await Promise.all([bridge.query([list('gone')]), vi.advanceTimersByTimeAsync(1_000)])
  land()
  await saved()
  await late

  expect(await copy.readFromCopy([list('salaries')])).toEqual([PAGE])
  expect((await copy.readFromCopy([list('gone')])) ?? []).toEqual([])
})

it('a reopen left while a page it never had still loads does not say the copy had everything', async () => {
  await tabWithAPage()
  const { bridge, copy } = await openTab()
  await Promise.all([bridge.query([PAGES]), saved()])
  answer = () => new Promise(() => {})
  void bridge.query([{ kinds: [30842], authors: [QA2] }])
  await saved()
  expect(copy.copyHeldAtOpen()).toEqual({ had: 'some', letGo: false })
})

it('signing out wipes it before the tab leaves, and an answer still on its way is not kept', async () => {
  const { bridge, signInCode } = await tabWithAPage()
  let land = () => {}
  answer = () => new Promise((resolve) => (land = () => resolve(new Response(JSON.stringify([PAGE])))))
  const late = bridge.query([PAGES]).catch(() => undefined)
  await vi.advanceTimersByTimeAsync(100)
  // What is on the device at the moment the sign-in goes: the tab leaves for Estiva ID right after.
  let left: string | undefined
  const remove = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(function (this: Storage, key: string) {
    if (key === TOKEN) left ??= onDisk()
    this.setItem(key, '')
  })
  signInCode.beginSignOut()
  await vi.advanceTimersByTimeAsync(0)
  remove.mockRestore()
  expect(left).toBe('[]')
  land()
  await saved()
  await late
  expect(onDisk()).toBe('[]')
})

it('a tab left open wipes its own when another tab signs out, and keeps nothing it reads after', async () => {
  const { bridge, copy } = await tabWithAPage()
  window.dispatchEvent(new StorageEvent('storage', { key: copy.OWNER_KEY, newValue: 'signed-out', storageArea: localStorage }))
  const read = bridge.query([PAGES])
  await saved()
  await read
  expect(onDisk()).toBe('[]')
})

it('a sign-in Estiva ID will not renew wipes it on the open page', async () => {
  const { signInCode } = await tabWithAPage()
  await signInCode.renew()
  await vi.advanceTimersByTimeAsync(0)
  expect(signInCode.sessionEnded()).toBe('session_expired')
  expect(onDisk()).toBe('[]')
})

it('opened with no sign-in, or one Estiva ID will not renew, it is wiped before anything can draw', async () => {
  await tabWithAPage()
  localStorage.removeItem(TOKEN)
  const kept = new Map(disk.records)
  await (await openTab()).boot.bootAuth()
  expect(onDisk()).toBe('[]')

  for (const [key, record] of kept) disk.records.set(key, record)
  signIn(QA1, -1)
  await (await openTab()).boot.bootAuth()
  expect(onDisk()).toBe('[]')
})

it('opened with a sign-in that ran out and cannot be renewed, it is wiped as the tab leaves for Estiva ID', async () => {
  await tabWithAPage()
  localStorage.setItem(TOKEN, JSON.stringify({ accessToken: 'token of a', pubkey: QA1, expiresAt: Date.now() - 1 }))
  expect(await (await openTab()).boot.bootAuth()).toEqual({ kind: 'leaving' })
  expect(onDisk()).toBe('[]')
})

it('a sign-in Leaf can still use keeps it at the open', async () => {
  await tabWithAPage()
  expect(await (await openTab()).boot.bootAuth()).toEqual({ kind: 'app' })
  expect(onDisk()).toContain('Salaries 2027')
})

it('somebody else signing in with no sign-out before finds nothing of the last person’s', async () => {
  await tabWithAPage()
  signIn(QA2)
  const { bridge, copy } = await openTab()
  expect(bridge.viewerPubkey()).toBe(QA2)
  await vi.advanceTimersByTimeAsync(0)
  expect(onDisk()).toBe('[]')
  expect(await copy.readFromCopy([PAGES])).toBeNull()
  expect(copy.copyKeptAtOpen()).toBe(false)
})

it('an answer asked for one person is never kept for the next, who signed in while it was on its way', async () => {
  signIn(QA1)
  const { bridge } = await openTab()
  let land = () => {}
  answer = () => new Promise((resolve) => (land = () => resolve(new Response(JSON.stringify([PAGE])))))
  const late = bridge.query([PAGES]).catch(() => undefined)
  await vi.advanceTimersByTimeAsync(100)
  signIn(QA2)
  expect(bridge.viewerPubkey()).toBe(QA2)
  land()
  await saved()
  await late
  expect(onDisk()).not.toContain('Salaries 2027')
})

it('read marks already read on this device are not asked of the signer again on the next open', async () => {
  const marks = { ...PAGE, id: '2'.repeat(64), kind: 30078, tags: [['d', 'estiva:muted:v1']], content: 'sealed marks' }
  answer = async () => new Response(JSON.stringify([marks]))
  signIn(QA1)
  const first = await openTab()
  const read = first.bridge.query([{ kinds: [30078], authors: [QA1] }])
  await saved()
  await read
  expect(await first.nip44.decrypt('sealed marks')).toBe('read sealed marks')
  await saved()

  const again = await openTab()
  expect(again.bridge.viewerPubkey()).toBe(QA1)
  await vi.advanceTimersByTimeAsync(0)
  expect(await again.nip44.decrypt('sealed marks')).toBe('read sealed marks')
  expect(device.decrypts).toBe(1)
})

it('read marks still being decrypted for one person are never kept for the next, who signed in meanwhile', async () => {
  const marks = { ...PAGE, id: '2'.repeat(64), kind: 30078, pubkey: QA2, tags: [['d', 'estiva:muted:v1']], content: 'sealed marks' }
  answer = async () => new Response(JSON.stringify([marks]))
  signIn(QA1)
  const { bridge, copy, nip44 } = await openTab()
  expect(bridge.viewerPubkey()).toBe(QA1)
  let land = () => {}
  device.answers = new Promise((resolve) => (land = resolve))
  const late = nip44.decrypt('sealed marks')
  await vi.advanceTimersByTimeAsync(100)
  signIn(QA2)
  const read = bridge.query([{ kinds: [30078], authors: [QA2] }])
  await saved()
  await read
  land()
  expect(await late).toBe('read sealed marks')
  await saved()
  expect(copy.plaintextFromCopy('sealed marks')).toBeUndefined()
  expect(onDisk()).not.toContain('read sealed marks')
})
