/**
 * A write the relay refuses reaches the error reports by its reason code alone (PROD-5): "refused: archived",
 * never the relay's sentence, which can quote a title, nor anything that was written.
 */
import { afterEach, expect, it, vi } from 'vitest'

const ME = 'a'.repeat(64)
const heard = vi.hoisted(() => [] as string[])
vi.mock('../lib/failureReports', () => ({ heardRefusal: (code: string) => heard.push(code) }))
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
// Signed here, not by Estiva ID: only the relay's answer is under test.
vi.mock('@estiva-app/identity', async (original) => ({
  ...(await original<object>()),
  estivaIdSigner: () => ({
    pubkey: 'a'.repeat(64),
    sign: async (event: Record<string, unknown>) => ({ created_at: 1, ...event, pubkey: 'a'.repeat(64), id: 'e'.repeat(64), sig: 's'.repeat(128) }),
  }),
}))

import { renderHook } from '@testing-library/react'
import { publish, query } from './bridge'
import { useRemoved } from './removed'

afterEach(() => {
  heard.length = 0
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const answering = (status: number, body: unknown) =>
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })))

const writing = { kind: 1111, created_at: 1, tags: [], content: 'Board offsite plan', pubkey: ME }

it('a write the relay refuses is heard by its reason code, without the relay’s sentence or what was written', async () => {
  answering(200, { accepted: false, message: 'restricted: archived: “Board offsite plan” is archived' })
  const result = await publish(writing)
  expect(result.ok).toBe(false)
  expect(heard).toEqual(['archived'])
})

it('a write the relay takes is not heard', async () => {
  answering(200, { accepted: true, message: '' })
  expect((await publish(writing)).ok).toBe(true)
  expect(heard).toEqual([])
})

it('a read refused as no member says the reader was removed, until a read is answered (LFB-39)', async () => {
  const { result } = renderHook(() => useRemoved())
  answering(403, { error: 'relay_membership_required' })
  await expect(query([{ kinds: [30840] }])).rejects.toThrow()
  await vi.waitFor(() => expect(result.current).toBe(true))
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 1000 })
  let land: (answer: Response) => void = () => {}
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => (land = resolve))))
  const next = query([{ kinds: [30842] }])
  await vi.waitFor(() => expect(fetch).toHaveBeenCalled())
  // Asking is not an answer.
  expect(result.current).toBe(true)
  land(new Response('[]', { status: 200 }))
  await next
  await vi.waitFor(() => expect(result.current).toBe(false))
})

it('a slow answer to a read sent before the removal does not bring the reader back (LFB-39)', async () => {
  const { result } = renderHook(() => useRemoved())
  let land: (answer: Response) => void = () => {}
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => (land = resolve))))
  const slow = query([{ kinds: [30843] }])
  await vi.waitFor(() => expect(fetch).toHaveBeenCalled())
  answering(403, { error: 'relay_membership_required' })
  await expect(query([{ kinds: [30840] }])).rejects.toThrow()
  await vi.waitFor(() => expect(result.current).toBe(true))
  land(new Response('[]', { status: 200 }))
  await slow
  expect(result.current).toBe(true)
})
