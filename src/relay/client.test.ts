import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
// Loaded once here, before any test's clock starts: the first load takes seconds on a busy machine, and
// inside the first test it ran that test out of time. Each test evaluates it again, in milliseconds.
import './client'

// So the first test, like the rest, evaluates the client under its own settings and not the load above.
beforeAll(() => vi.resetModules())

/**
 * The tab's one relay connection. A fake socket stands in for the relay, so this
 * runs with no network, and counts the sockets opened.
 */
class FakeSocket {
  static opened = 0
  static last: FakeSocket | null = null
  static sent: unknown[][] = []
  onopen: (() => void) | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  onclose: (() => void) | null = null
  onerror: (() => void) | null = null
  constructor() {
    FakeSocket.opened += 1
    FakeSocket.last = this
  }
  send(data: string) {
    FakeSocket.sent.push(JSON.parse(data) as unknown[])
  }
  close() {}
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.resetModules()
  vi.doUnmock('../auth/estivaId')
  vi.doUnmock('../auth/deviceKeys')
  FakeSocket.opened = 0
  FakeSocket.sent = []
})

describe('the relay client', () => {
  it('opens no connection when no relay is set', async () => {
    vi.stubEnv('VITE_RELAY_URL', '')
    vi.stubEnv('VITE_ESTIVA_ID_ORIGIN', 'http://localhost:8787')
    vi.stubEnv('VITE_ESTIVA_ID_CLIENT_ID', 'leaf')
    vi.stubGlobal('WebSocket', FakeSocket)
    const { relayClient } = await import('./client')
    expect(relayClient()).toBeNull()
    expect(FakeSocket.opened).toBe(0)
  })

  it('opens no connection with a relay and no sign-in', async () => {
    vi.stubEnv('VITE_RELAY_URL', 'http://localhost:3000')
    vi.stubEnv('VITE_ESTIVA_ID_ORIGIN', '')
    vi.stubGlobal('WebSocket', FakeSocket)
    const { relayClient } = await import('./client')
    expect(relayClient()).toBeNull()
    expect(FakeSocket.opened).toBe(0)
  })

  it('holds one connection per tab, however often it is asked', async () => {
    vi.stubEnv('VITE_RELAY_URL', 'http://localhost:3000')
    vi.stubEnv('VITE_ESTIVA_ID_ORIGIN', 'http://localhost:8787')
    vi.stubEnv('VITE_ESTIVA_ID_CLIENT_ID', 'leaf')
    vi.stubGlobal('WebSocket', FakeSocket)
    const { relayClient } = await import('./client')
    const first = relayClient()
    expect(first).not.toBeNull()
    expect(relayClient()).toBe(first)
    expect(FakeSocket.opened).toBe(1)
    first?.close()
  })

  it('opened while an ended sign-in is still being renewed, it signs in with the renewed one', async () => {
    const ME = 'a'.repeat(64)
    vi.stubEnv('VITE_RELAY_URL', 'http://localhost:3000')
    vi.stubEnv('VITE_ESTIVA_ID_ORIGIN', 'http://localhost:8787')
    vi.stubEnv('VITE_ESTIVA_ID_CLIENT_ID', 'leaf')
    vi.stubGlobal('WebSocket', FakeSocket)
    let renewed!: (token: string) => void
    vi.doMock('../auth/estivaId', () => ({
      currentToken: () => null,
      heldToken: () => ({ accessToken: 'ended', pubkey: ME }),
      renew: () => new Promise<string>((resolve) => (renewed = resolve)),
    }))
    // Estiva ID signs only for a sign-in that can still be used.
    vi.doMock('../auth/deviceKeys', () => ({
      signOnDevice: async (event: object, token: string) => {
        if (token !== 'renewed') throw new Error('401')
        return { ...event, pubkey: ME, id: 'f'.repeat(64), sig: 'e'.repeat(128) }
      },
    }))
    const { relayClient } = await import('./client')
    const client = relayClient()
    expect(client).not.toBeNull()
    FakeSocket.last?.onopen?.()
    FakeSocket.last?.onmessage?.({ data: JSON.stringify(['AUTH', 'challenge']) })
    await vi.waitFor(() => expect(renewed).toBeTruthy())
    expect(FakeSocket.sent.filter(([word]) => word === 'AUTH')).toHaveLength(0)
    renewed('renewed')
    await vi.waitFor(() => expect(FakeSocket.sent.filter(([word]) => word === 'AUTH')).toHaveLength(1))
    client?.close()
  })

  it('opened on an ended sign-in Estiva ID then refuses to renew, it is never signed in', async () => {
    const ME = 'a'.repeat(64)
    vi.useFakeTimers()
    vi.stubEnv('VITE_RELAY_URL', 'http://localhost:3000')
    vi.stubEnv('VITE_ESTIVA_ID_ORIGIN', 'http://localhost:8787')
    vi.stubEnv('VITE_ESTIVA_ID_CLIENT_ID', 'leaf')
    vi.stubGlobal('WebSocket', FakeSocket)
    let held: { accessToken: string; pubkey: string } | null = { accessToken: 'ended', pubkey: ME }
    vi.doMock('../auth/estivaId', () => ({
      currentToken: () => null,
      heldToken: () => held,
      renew: async () => {
        held = null
        return null
      },
    }))
    // The key on the device signs for its person, whatever the token.
    vi.doMock('../auth/deviceKeys', () => ({ signOnDevice: async (event: object) => ({ ...event, pubkey: ME, id: 'f'.repeat(64), sig: 'e'.repeat(128) }) }))
    const { relayClient } = await import('./client')
    const client = relayClient()
    FakeSocket.last?.onopen?.()
    FakeSocket.last?.onmessage?.({ data: JSON.stringify(['AUTH', 'challenge']) })
    await vi.advanceTimersByTimeAsync(1000)
    expect(held).toBeNull()
    expect(FakeSocket.sent.filter(([word]) => word === 'AUTH')).toHaveLength(0)
    client?.close()
    vi.useRealTimers()
  })
})
