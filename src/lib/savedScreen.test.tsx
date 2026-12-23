/**
 * What Leaf decides about a screen as it was last seen (LEAFO-5): which pages, whose, and when it goes. How one is shown
 * and gives way to the live page is the shared package's, and tested there.
 */
import { memorySnapshotStorage } from '@estiva-app/platform'
import { savedScreenScript } from '@estiva-app/platform/saved-screen'
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthShell } from '../auth/AuthShell'
import { clearDeviceCopy, openDeviceCopy, OWNER_KEY, resetDeviceCopyForTests } from '../relay/deviceCopy'
import { noteListedTeams, savedScreen } from './savedScreen'

const RELAY = 'https://relay.test'
const ME = 'a'.repeat(64)
const SOMEONE = 'b'.repeat(64)
const TOPIC = '/topic/de0f339b-f24e-4d3c-8932-459a11fc9f71'

/** Leaf opens the copy for this person, wiping what another one left first. */
async function opensFor(person: string) {
  openDeviceCopy(RELAY, person)
  await vi.advanceTimersByTimeAsync(100)
  expect(localStorage.getItem(OWNER_KEY)).toContain(person)
}

/** The page at `path` shows `words` until it is kept. */
async function seen(path: string, words: string, loaded = true) {
  history.replaceState(null, '', path)
  document.head.innerHTML = '<link rel="stylesheet" href="/assets/index-abc.css">'
  document.body.innerHTML = `<div id="root"><main><div ${loaded ? 'data-loaded' : ''}>${words}</div></main></div>`
  const stop = savedScreen.keep()
  await vi.advanceTimersByTimeAsync(3_500)
  stop()
}

/** What a new tab at `path` shows before Leaf's code has loaded. */
function opened(path: string): string | undefined {
  history.replaceState(null, '', path)
  document.body.innerHTML = '<div id="root"></div>'
  new Function(savedScreenScript('leaf'))()
  return document.getElementById('leaf-picture')?.textContent ?? undefined
}

describe('a page as it was last seen', () => {
  beforeEach(async () => {
    vi.useFakeTimers()
    localStorage.clear()
    resetDeviceCopyForTests(memorySnapshotStorage())
    localStorage.setItem('leaf.estiva-id.token', JSON.stringify({ accessToken: 'at', refreshToken: 'rt', pubkey: ME, expiresAt: 0 }))
    await opensFor(ME)
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  // A module of its own: a tab told this saves nothing until it is loaded again.
  it('is not saved again by a tab still showing a team another tab was told is lost', async () => {
    vi.resetModules()
    const fresh = await import('./savedScreen')
    fresh.noteListedTeams(['launch', 'sales'])
    localStorage.setItem('leaf.listedTeams', JSON.stringify(['launch']))
    window.dispatchEvent(new StorageEvent('storage', { key: 'leaf.listedTeams', newValue: JSON.stringify(['launch']) }))
    history.replaceState(null, '', '/')
    document.body.innerHTML = '<div id="root"><main><div data-loaded>Sales plan</div></main></div>'
    const stop = fresh.savedScreen.keep()
    await vi.advanceTimersByTimeAsync(3_500)
    stop()
    expect(opened('/')).toBeUndefined()
  })

  it('goes when a team listed to this tab is no longer listed', async () => {
    noteListedTeams(['launch', 'sales'])
    await seen('/', 'Sales plan')
    noteListedTeams(['launch', 'sales'])
    expect(opened('/')).toBe('Sales plan')
    noteListedTeams(['launch'])
    expect(opened('/')).toBeUndefined()
  })

  it('is on screen at once in the next tab for Home and an initiative, and not for a document', async () => {
    await seen('/', 'Recent pages')
    await seen(TOPIC, 'Launch')
    await seen('/document/3b0a4b52-5d1c-4f3a-9d3e-0a4c4f6f7a11', 'Launch plan')
    expect(opened('/')).toBe('Recent pages')
    expect(opened(TOPIC)).toBe('Launch')
    expect(opened('/document/3b0a4b52-5d1c-4f3a-9d3e-0a4c4f6f7a11')).toBeUndefined()
  })

  it("is the good one last seen, not a page that says it didn't load", async () => {
    await seen(TOPIC, 'Launch')
    await seen(TOPIC, 'This initiative didn’t load.', false)
    expect(opened(TOPIC)).toBe('Launch')
  })

  it('goes at sign-out, and when somebody else opens Leaf on this computer', async () => {
    await seen('/', 'Recent pages')
    await opensFor(SOMEONE)
    expect(Object.keys(localStorage).filter((key) => localStorage.getItem(key)?.includes('Recent pages'))).toEqual([])

    await opensFor(ME)
    await seen('/', 'Recent pages')
    expect(opened('/')).toBe('Recent pages')
    await clearDeviceCopy()
    expect(Object.keys(localStorage).filter((key) => localStorage.getItem(key)?.includes('Recent pages'))).toEqual([])
  })

  it('never covers the sign-in screen, and the sign-in screen is never kept', async () => {
    await seen('/', 'Recent pages')
    expect(opened('/')).toBe('Recent pages')
    render(<AuthShell state={{ phase: 'authenticating', reason: 'no_session' }} onContinue={() => undefined} />, {
      container: document.getElementById('root')!,
    })
    expect(document.getElementById('leaf-picture')).toBeNull()

    // The key is locked: the page is still there, hidden under the Continue screen.
    document.getElementById('root')!.insertAdjacentHTML('afterbegin', '<div style="display:none"><main>Half a page</main></div>')
    const stop = savedScreen.keep()
    await vi.advanceTimersByTimeAsync(3_500)
    stop()
    cleanup()
    expect(opened('/')).toBe('Recent pages')
  })
})
