import { createEstivaId, isRecoverable, leaveSignOutNote, type ComeBack, type Renewal, type ShellReason, type StoredToken } from '@estiva-app/identity'
import { waitingOn } from '@estiva-app/platform'
import { forgetHeldSends, leavingToSignIn } from '@estiva-app/ui'
import { ID_CONFIG } from '../config'
import { clearDeviceCopy } from '../relay/deviceCopy'
import { draftsBelongTo } from '@estiva-app/conversation'
import { forgetIfSignedOutSince, forgetKept } from './forgetKept'
import { forgetTyped } from './forgetTyped'
import { SIGNED_OUT_KEY, holdTyping, holdTypingFor, signedOutSinceLoad } from './heldTyping'
import { KEY_PREFIX, TOKEN_KEY } from './sessionKey'

/**
 * Signing in with Estiva ID, the way Ship does: `@estiva-app/identity` holds the
 * flow, this file the app's choices.
 *
 * - The redirect is the origin and a slash, never the current path: Estiva ID
 *   compares it exactly against the one address registered for the app.
 * - The session lives in localStorage, so it outlives a tab; a sign-in's
 *   single-use credentials in sessionStorage, per tab.
 * - Since AUT-5 (Ship's AUT-4) a sign-in that ends while Leaf is open asks for
 *   the passkey on the page, and two tabs share one renewal.
 */
const client = ID_CONFIG
  ? createEstivaId({
      base: ID_CONFIG.base,
      clientId: ID_CONFIG.clientId,
      redirectUri: () => `${window.location.origin}/`,
      storage: () => (typeof localStorage === 'undefined' ? null : localStorage),
      pendingStore: () => (typeof sessionStorage === 'undefined' ? null : sessionStorage),
      keyPrefix: KEY_PREFIX,
      navigate: (url) => {
        // Nothing a listener does may keep the tab from signing in.
        for (const leave of leavingListeners)
          try {
            leave()
          } catch {
            // A timer that fails only loses this one timing.
          }
        // To sign in, a comment sent and not yet signed goes out once the tab is back (PEEKS-18); a sign-out forgets it.
        if (new URL(url).pathname.startsWith('/logout')) forgetHeldSends()
        else leavingToSignIn()
        window.location.assign(url)
      },
      // A token request (the sign-in's code, a renewal) is a wait on Estiva ID in the page-open timing, until its answer.
      // why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-page-open-timing-also-carries-where-its-wait-went-and-a-move-inside-the-app-sends-it-too.md
      fetch: (url, init) => {
        const waited = waitingOn('id')
        return fetch(url, init).finally(waited)
      },
    })
  : null

const leavingListeners = new Set<() => void>()

/** Calls back just before this tab leaves for Estiva ID to sign in: the page-open timer carries its open across. */
export function onLeavingForSignIn(listener: () => void): () => void {
  leavingListeners.add(listener)
  return () => leavingListeners.delete(listener)
}

export const signInAvailable = client !== null

/** A token that is present and usable for another minute, or `null`: what the boot asks. */
export function currentToken(): StoredToken | null {
  return client?.validToken(Date.now() + 60_000) ?? null
}

/**
 * The session this page holds, expired or not: whose page it is, and the bearer
 * the signers present. Not {@link currentToken}: in its last minute, or while a
 * renewal is still out, that one is `null`, and a signer given nothing treats it
 * as an expiry without renewing (as Ship's `api/store.ts`, AUT-4).
 */
export function heldToken(): StoredToken | null {
  return client?.storedToken() ?? null
}

let schedule: { cancel: () => void } | null = null

/**
 * Renew before the token expires, and when the tab is shown again or the network
 * comes back (identity 0.3.0, under a Web Lock, so two tabs spend one refresh
 * token). A refusal ends the sign-in on this page: {@link SessionGate} draws the
 * passkey screen in its place. Idempotent: a second schedule would spend a
 * refresh token the first had just been given.
 */
export function startRenewal(): void {
  schedule?.cancel()
  schedule = client?.scheduleRenewal({ onEnded: () => endSession('session_expired') }) ?? null
}

/**
 * Whether this page's sign-in has ended, and why: a renewal Estiva ID refused,
 * or another tab signing out. The one thing `SessionGate` subscribes to.
 */
let ended: ShellReason | null = null
const endedListeners = new Set<() => void>()

function endSession(given: ShellReason): void {
  if (ended) return
  // A sign-in ended by a sign-out only the note told of: that clears here, and holds nothing either.
  if (given === 'session_expired') forgetIfSignedOutSince()
  // A renewal refused because another tab signed out while it was out is that sign-out, whichever this tab hears first.
  const reason = given === 'session_expired' && signedOutSinceLoad() ? 'no_session' : given
  // Before the screen takes the page's place, while what was typed is still there to read; not for a sign-out.
  if (reason === 'session_expired') holdTyping()
  ended = reason
  // What Leaf kept of what this person read lasts as long as their sign-in (LEAFO-4).
  // why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/leaf-keeps-its-own-copy-as-ship-does-and-a-document-shown-from-it-can-be-typed-in-at-once.md
  void clearDeviceCopy()
  schedule?.cancel()
  for (const listener of endedListeners) listener()
}

/**
 * The signer on the device says the person is not signed in to Estiva ID on this
 * browser, or holds another person's key (77d13eb4). SPEC §4.3: the app treats
 * its own sign-in as ended, and the passkey screen takes the page's place, with
 * what was typed held. Never a renewal first: Leaf's token renews fine (its
 * refresh token lives with the sign-in on the server, not the browser's
 * cookie), so renewing and asking again only meets the same answer. Before
 * this, Leaf drew "Could not load — the sign-in had ended" (Sentry LEAF-Q:
 * Miky, 17 Dec, after Edge dropped Estiva ID's cookie overnight).
 */
export function endSessionSignedOutOfEstivaId(): void {
  endSession('session_expired')
}

export function sessionEnded(): ShellReason | null {
  return ended
}

export function subscribeSessionEnded(listener: () => void): () => void {
  endedListeners.add(listener)
  return () => endedListeners.delete(listener)
}

/**
 * The unsent comments kept here are this person's from now on, and anybody else's go (LEAFO-12). Called before the
 * app's code opens the device copy, whose owner mark says whose they were.
 */
export function keepOwnDrafts(): void {
  try {
    const person = client?.storedToken()?.pubkey
    if (person) draftsBelongTo(window.localStorage, person, window.localStorage.getItem('leaf-device-copy-owner'))
  } catch {
    // Blocked storage keeps no draft.
  }
}

/**
 * Follow the other tabs, which share the session in localStorage:
 *
 * - **another tab renewed:** nothing to do; the schedule and the signers read
 *   the stored token when they next need it;
 * - **another tab signed out, or its renewal was refused:** the token is gone,
 *   and this tab draws the sign-in screen at once, not at its next save;
 * - **somebody else signed in, or a session came back after this page lost
 *   it:** reload, since everything under this page was read as the last person.
 */
export function followOtherTabs(): () => void {
  if (!client || typeof window === 'undefined') return () => {}
  const person = client.storedToken()?.pubkey
  holdTypingFor(person)
  const follow = (event: StorageEvent) => {
    if (event.storageArea !== window.localStorage || (event.key !== TOKEN_KEY && event.key !== null)) return
    const token = client.storedToken()
    // Signed out in another tab: what this tab held to send again is forgotten too (PEEKS-18).
    if (token === null && (event.key === null || signedOutSinceLoad())) forgetHeldSends()
    if (token === null) endSession(event.key === null ? 'no_session' : 'session_expired')
    else if (ended || token.pubkey !== person) window.location.reload()
  }
  window.addEventListener('storage', follow)
  return () => window.removeEventListener('storage', follow)
}

/** Whether an expired access token can be renewed here without leaving the page, for `decideBoot`. */
export function canRenew(): boolean {
  return client?.storedToken()?.refreshToken !== undefined
}

/** Spend the stored refresh token once, for the boot's `renew` step. */
export async function renewInPlace(): Promise<Renewal> {
  if (!client) return { outcome: 'none' }
  const renewal = await client.renew()
  if (renewal.outcome === 'refused') endSession('session_expired')
  return renewal
}

/**
 * For the signers' `renew`, so a 401 from `/sign` is an invisible retry. A
 * refusal ends the sign-in on this page too; `null` when there is no new token.
 */
export async function renew(): Promise<string | null> {
  if (!client) return null
  const renewal = await client.renew()
  if (renewal.outcome === 'refused') endSession('session_expired')
  return renewal.outcome === 'renewed' ? renewal.token.accessToken : null
}

export async function beginSignIn(options: { silent?: boolean } = {}): Promise<void> {
  await client?.beginSignIn(here(), options)
}

const here = () => `${window.location.pathname}${window.location.search}${window.location.hash}`

/** How the sign-in screen goes back by itself once its person signs in again in any app (PEEKS-32), if a sign-in can help. */
export function comeBack(reason: ShellReason): ComeBack | undefined {
  return isRecoverable(reason) ? client?.comeBack(here) : undefined
}

/**
 * Leave for Estiva ID to end the session there; nothing held from an ending stays on the device, nor the copy of what
 * this reader read, with the links they found not available and the shapes their cards drew at, nor the comment
 * box's drafts (LEAFO-12).
 */
export function beginSignOut(): void {
  // First, so a tab closed during the clear has signed the person out all the same.
  if (ID_CONFIG) leaveSignOutNote(ID_CONFIG.base)
  forgetTyped()
  // Before the token goes, so the other tabs read its removal as a sign-out and hold nothing.
  try {
    localStorage.setItem(SIGNED_OUT_KEY, String(Date.now()))
  } catch {
    // Blocked storage: the other tabs hear nothing either.
  }
  // The copy goes first, waiting about a second at most, so a browser whose storage is stuck never keeps anyone signed in.
  void clearDeviceCopy().then(() => {
    forgetKept()
    client?.beginSignOut()
  })
}

export async function completeSignIn(): Promise<{ token: StoredToken; returnTo: string }> {
  if (!client) throw new Error('this build offers no sign-in')
  return client.completeSignIn(window.location.search)
}

export function stashShellReason(reason: ShellReason): void {
  client?.stashShellReason(reason)
}

export function takeShellReason() {
  return client?.takeShellReason() ?? null
}

/** Where the sign-in in the air began, as `beginSignIn` stored it. Single-use. */
export function takeReturnTo(): string | null {
  return client?.takeReturnTo() ?? null
}

export function callbackParams(): { code?: string; error?: string } | null {
  const params = new URLSearchParams(window.location.search)
  const code = params.get('code') ?? undefined
  const error = params.get('error') ?? undefined
  return code || error ? { code, error } : null
}

export function clearQuery(): void {
  window.history.replaceState({}, '', window.location.pathname)
}

export function guardAttemptedAt(): number | null {
  if (typeof sessionStorage === 'undefined') return null
  const raw = sessionStorage.getItem('estiva.authShell.silentAttempt')
  const at = raw ? Number(raw) : NaN
  return Number.isFinite(at) ? at : null
}

/**
 * Who Estiva ID says this is. Asked of its directory with the token, so the
 * answer also proves Estiva ID accepted the sign-in.
 */
export async function whoAmI(): Promise<{ name?: string; email?: string } | null> {
  const token = heldToken()
  if (!ID_CONFIG || !token) return null
  // A wait on Estiva ID in the page-open timing, until its answer is read.
  const waited = waitingOn('id')
  let entry: { displayName?: string; email?: string }
  try {
    const response = await fetch(`${ID_CONFIG.base}/directory/${token.pubkey}`, { headers: { Authorization: `Bearer ${token.accessToken}` } })
    if (!response.ok) return null
    entry = (await response.json()) as { displayName?: string; email?: string }
  } finally {
    waited()
  }
  return { name: entry.displayName, email: entry.email }
}
