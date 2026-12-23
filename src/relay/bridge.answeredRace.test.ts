/**
 * Two people save one page at the same moment (LFB-13): the relay refuses the later save as a `conflict`, and the save is
 * written again after the newer one. A save that went through is no error, so it reports none.
 */
import { afterEach, expect, it, vi } from 'vitest'
import type { UnsignedEvent } from '@estiva-app/protocol'
import { reportRefusalsTo } from '../lib/failureReports'

const ME = 'a'.repeat(64)
vi.mock('../config', () => ({
  ID_CONFIG: { base: 'https://id.estiva.app', clientId: 'estiva-leaf' },
  APP_TITLE: 'Leaf',
  RELAY_URL: 'https://estiva.estiva.app',
}))
vi.mock('../auth/estivaId', () => ({
  heldToken: () => ({ accessToken: 'at', pubkey: 'a'.repeat(64), expiresAt: Date.now() + 3_600_000 }),
  renew: vi.fn(),
  sessionEnded: vi.fn(),
}))
// Signed here, not by Estiva ID: only the relay's answers are under test.
vi.mock('@estiva-app/identity', async (original) => {
  let signed = 0
  return {
    ...(await original<object>()),
    estivaIdSigner: () => ({
      pubkey: 'a'.repeat(64),
      sign: async (event: Record<string, unknown>) => ({ ...event, pubkey: 'a'.repeat(64), id: (++signed).toString(16).padStart(64, '0'), sig: 's'.repeat(128) }),
    }),
  }
})

import { changeWriter } from './bridge'
import { writeChange } from './writeChange'

const FIRST = '1'.repeat(64)
const THEIRS = '2'.repeat(64)
const heard: string[] = []
reportRefusalsTo((code) => heard.push(code))

/** The relay: `answers` in turn, to each event it is sent. */
let sent: { tags: string[][] }[] = []
function answering(...answers: { accepted: boolean; message: string }[]) {
  sent = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)))
      return new Response(JSON.stringify(answers[sent.length - 1]), { status: 200 })
    }),
  )
}
const theirs = { id: THEIRS, kind: 1851, pubkey: 'c'.repeat(64), created_at: 1, tags: [['field', 'title'], ['value', 'Their title']], content: '', sig: '' }
const saveTitle = (query = async () => [theirs]) =>
  writeChange({
    field: 'title',
    value: 'My title',
    prev: FIRST,
    build: (input): UnsignedEvent => ({ kind: 1851, pubkey: ME, created_at: 2, tags: [['field', 'title'], ['value', input.value], ['prev', input.prev]], content: '' }),
    sign: changeWriter.sign,
    publish: changeWriter.publish,
    query,
    current: async () => theirs,
  })
const follows = () => sent.map((event) => event.tags.find((t) => t[0] === 'prev')?.[1])

afterEach(() => {
  heard.length = 0
  vi.unstubAllGlobals()
})

it('a save that lost a race is written again after the newer one, and nothing is reported', async () => {
  answering({ accepted: false, message: `conflict: title follows ${THEIRS}` }, { accepted: true, message: '' })
  expect((await saveTitle()).ok).toBe(true)
  expect(follows()).toEqual([FIRST, THEIRS])
  expect(heard).toEqual([])
})

it('written again and refused for another reason, the save is reported by that reason', async () => {
  answering({ accepted: false, message: `conflict: title follows ${THEIRS}` }, { accepted: false, message: 'restricted: archived: “My title” is archived' })
  expect((await saveTitle()).ok).toBe(false)
  expect(heard).toEqual(['archived'])
})

it('given up on because the newer change could not be read, the lost save is reported', async () => {
  answering({ accepted: false, message: `conflict: title follows ${THEIRS}` })
  await expect(
    saveTitle(async () => {
      throw new TypeError('Failed to fetch')
    }),
  ).rejects.toThrow('Failed to fetch')
  expect(heard).toEqual(['conflict'])
})
