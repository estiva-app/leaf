/**
 * The app, or the passkey screen once the sign-in ends (AUT-4 in Ship, AUT-5 here), or the
 * Continue screen while the key is not open on this browser (PEEKS-7).
 *
 * Instead of the page, not over it, as Peek's `AuthGate`: a signed-out page left
 * mounted under the screen stays reachable by keyboard, copy, print and any
 * dialog it had open, and the copy of what was read must go at sign-out
 * (why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/peek-keeps-a-plain-copy-on-the-device-until-sign-out.md).
 * The route stays in the address bar, which is where Continue sends the person
 * back to, and what they were typing is held on the device as the page
 * unmounts ({@link holdTyping}). The ending comes from {@link sessionEnded}: a
 * renewal Estiva ID refused, or another tab signing out.
 *
 * A locked key is no sign-out: the person is still signed in, so the page stays
 * mounted under the Continue screen, hidden, as Peek's `KeyGate`.
 */
import { useEffect, useSyncExternalStore, type ReactNode } from 'react'
import { leavingToSignIn } from '@estiva-app/ui'
import { AuthShell } from './AuthShell'
import { enterFromShell } from './boot'
import { comeBack, sessionEnded, subscribeSessionEnded } from './estivaId'
import { checkKeyWhileSignedOut, keyOpensInFrame, tapFrameUrl, useLockedKeyUrl } from './deviceKeys'

/** The app, or the sign-in screen once the sign-in ends, or the Continue screen while the key is locked. */
export function SessionGate({ children }: { children: ReactNode }) {
  const reason = useSyncExternalStore(subscribeSessionEnded, sessionEnded)
  if (!reason) return <KeyGate>{children}</KeyGate>
  // Another tab signing out is a sign-out, not an ending: the plain screen, as Peek draws it.
  return <SignedOutShell reason={reason} />
}

/**
 * The sign-in screen once the sign-in has ended. Leaf goes back by itself once its person signs in again in any app
 * (PEEKS-32). On Safari, a sign-out of Estiva ID also wipes the key in Leaf's frame.
 */
export function SignedOutShell({ reason }: { reason: NonNullable<ReturnType<typeof sessionEnded>> }) {
  useEffect(() => checkKeyWhileSignedOut(comeBack(reason)), [reason])
  return <AuthShell state={{ phase: 'authenticating', reason }} onContinue={() => void enterFromShell()} />
}

/** When this tab last went to the Continue card, so a return still locked shows the screen, not another trip. */
const CARD_KEY = 'estiva.leaf.cardAt'

/** The tab goes to the Continue card: a comment sent and not yet signed goes out once it is back (PEEKS-18). */
function toSignIn(url: string) {
  leavingToSignIn()
  window.location.assign(url)
}

/** The Continue card, told where to send the person once the key is open. */
const cardUrl = (locked: string) =>
  `${locked}${locked.includes('?') ? '&' : '?'}return=${encodeURIComponent(window.location.href)}`

/**
 * Signed in, but no key is open on this browser, so a request waits on the
 * device's signer. Chrome and Edge send the tab to Estiva ID's one Continue
 * card, which sends the person back after the tap (Miky, 11 Dec, for Peek).
 * Safari keeps each app its own copy: there the tap is Leaf's sign-in screen
 * with the passkey button inside Leaf's frame, see `deviceKeys.ts`.
 */
export function KeyGate({ children }: { children: ReactNode }) {
  const lockedUrl = useLockedKeyUrl()
  const toCard = lockedUrl ? cardUrl(lockedUrl) : undefined
  useEffect(() => {
    if (!toCard || keyOpensInFrame()) return
    // Back from the card within the minute and still locked: show the sign-in screen, not another trip.
    // Where the browser keeps no site data the stamp cannot be kept either: the person taps instead.
    try {
      const last = Number(sessionStorage.getItem(CARD_KEY) ?? 0)
      if (Date.now() - last < 60_000) return
      sessionStorage.setItem(CARD_KEY, String(Date.now()))
    } catch {
      return
    }
    toSignIn(toCard)
  }, [toCard])
  // The app stays mounted under the screen, so a draft or scroll position survives a lock that opens again.
  return (
    <>
      <div style={{ display: lockedUrl ? 'none' : 'contents' }}>{children}</div>
      {lockedUrl && (
        <AuthShell
          state={{ phase: 'authenticating', reason: 'no_session' }}
          onContinue={() => toSignIn(cardUrl(lockedUrl))}
          {...(keyOpensInFrame() ? { tapFrameSrc: tapFrameUrl() } : {})}
        />
      )}
    </>
  )
}
