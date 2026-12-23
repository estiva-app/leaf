/**
 * Leaf on its sign-in screen goes back by itself after one tap in another app (PEEKS-32). Leaf's sign-in and the shared
 * package are the real ones; Estiva ID's signer page is stood in for.
 */
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'

const ANA = 'a1'.repeat(32)
const BEN = 'b2'.repeat(32)

interface Reply {
  id?: string
  result?: string
  error?: string
}

const signer = vi.hoisted(() => ({
  signedIn: null as string | null,
  /** Whom it said is signed in, in order. */
  said: [] as string[],
  pages: new Set<(reply: Reply) => void>(),
}))

vi.mock('@estiva-app/identity', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@estiva-app/identity')>()),
  frameTransport: () => {
    let deliver: (reply: Reply) => void = () => {}
    return {
      send: ({ id, method }: { id: string; method: string }) =>
        queueMicrotask(() => {
          if (!signer.signedIn) return deliver({ id, error: 'not_signed_in' })
          if (method === 'connect') return deliver({ id, result: 'ack' })
          signer.said.push(signer.signedIn)
          deliver({ id, result: signer.signedIn })
        }),
      listen: (on: (reply: Reply) => void) => {
        deliver = on
        signer.pages.add(on)
        return () => void signer.pages.delete(on)
      },
      reload: async () => {},
      close: () => {},
    }
  },
}))
vi.mock('../config', () => ({
  ID_CONFIG: { base: 'https://id.estiva.app', clientId: 'estiva-leaf' },
  RELAY_URL: 'https://estiva.estiva.app',
  APP_TITLE: 'Leaf',
}))

import { endSessionSignedOutOfEstivaId } from './estivaId'
import { forgetKept } from './forgetKept'
import { SessionGate, SignedOutShell } from './SessionGate'

const assign = vi.fn<(url: string) => void>()

beforeAll(() => {
  // The signer answers registered apps only: this page is Leaf on its own address, at a block of a page.
  vi.stubGlobal('location', Object.assign(new URL('https://leaf.estiva.app/doc/plan#block-2'), { assign }))
})

beforeEach(() => {
  signer.signedIn = null
  signer.said = []
  assign.mockClear()
  sessionStorage.clear()
  localStorage.clear()
  localStorage.setItem(
    'leaf.estiva-id.token',
    JSON.stringify({ accessToken: 'at', pubkey: ANA, expiresAt: Date.now() + 3_600_000, refreshToken: 'rt' }),
  )
})
afterEach(cleanup)

/** Long enough for the app to leave once it was answered: leaving takes one digest, made off this thread. */
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setImmediate(resolve))
    await crypto.subtle.digest('SHA-256', new Uint8Array(1024))
    await new Promise((resolve) => setImmediate(resolve))
  })

/** Somebody taps in another app: Estiva ID's signer says so, unasked. */
const signsIn = async (person: string) => {
  signer.signedIn = person
  act(() => {
    for (const deliver of [...signer.pages]) deliver({ result: 'signed_in' })
  })
  await settle()
}

it('goes back to the block it was on, asking nothing, once its own person signs in; not for somebody else', async () => {
  render(
    <SessionGate>
      <p>The page you were writing</p>
    </SessionGate>,
  )
  act(() => endSessionSignedOutOfEstivaId())
  expect(screen.queryByText('The page you were writing')).toBeNull()

  await signsIn(BEN)
  await vi.waitFor(() => expect(signer.said).toContain(BEN))
  await settle()
  expect(assign).not.toHaveBeenCalled()

  await signsIn(ANA)
  await vi.waitFor(() => expect(assign).toHaveBeenCalledTimes(1))
  const url = new URL(assign.mock.calls[0]![0])
  expect(url.origin + url.pathname).toBe('https://id.estiva.app/authorize')
  expect(url.searchParams.get('prompt')).toBe('none')
  expect(sessionStorage.getItem('leaf.estiva-id.returnTo')).toBe('/doc/plan#block-2')
})

it('waits for a click after a sign-out in another app, though the same person signs in again', async () => {
  forgetKept()
  render(<SignedOutShell reason="no_session" />)
  await signsIn(ANA)
  expect(assign).not.toHaveBeenCalled()
})

it('waits when a sign-in cannot help', async () => {
  render(<SignedOutShell reason="identity_inactive" />)
  await signsIn(ANA)
  expect(assign).not.toHaveBeenCalled()
})
