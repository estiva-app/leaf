// @vitest-environment jsdom
/**
 * A sign-out anywhere makes every open tab of Leaf start over (LEAFO-12), some seconds later, or up to a minute in a
 * hidden tab. Somebody may have signed in again by then: Leaf waits for a click all the same (PEEKS-32).
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('../config', () => ({
  ID_CONFIG: { base: 'https://id.estiva.app', clientId: 'estiva-leaf' },
  RELAY_URL: 'https://estiva.estiva.app',
  APP_TITLE: 'Leaf',
}))

import { bootAuth } from './boot'

const reload = vi.fn()
const assign = vi.fn<(url: string) => void>()

beforeEach(() => {
  sessionStorage.clear()
  localStorage.clear()
  localStorage.setItem('leaf.estiva-id.token', JSON.stringify({ accessToken: 'at', refreshToken: 'rt', expiresAt: Date.now() + 600_000, pubkey: 'a1'.repeat(32) }))
  vi.stubGlobal('location', Object.assign(new URL('https://leaf.estiva.app/doc/plan'), { reload, assign }))
})

afterEach(() => {
  document.cookie = 'estiva_signed_out=; max-age=0'
  vi.unstubAllGlobals()
})

it('stays on its sign-in screen when the tab starts over after a sign-out, asking Estiva ID nothing', async () => {
  await import('./forgetFirst')
  document.cookie = 'estiva_signed_out=1700000000000'
  window.dispatchEvent(new Event('focus'))
  expect(reload).toHaveBeenCalledOnce()

  // The page loads again.
  expect((await bootAuth()).kind).toBe('shell')
  expect(assign).not.toHaveBeenCalled()
})
