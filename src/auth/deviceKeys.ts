/**
 * Leaf signs and decrypts on the person's device (PEEKS-7), through the part
 * every app shares, `@estiva-app/identity`'s `deviceKeys`, as Peek does.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-persons-key-lives-only-on-their-devices-and-a-lost-key-is-replaced-not-restored.md
 *
 * Estiva ID's `/signer` page runs in a hidden frame and holds the unlocked key;
 * Leaf asks it in NIP-46's words and never receives the key. Where the signer
 * is not there (a preview or local address is no registered app) or this
 * person's key does not open on devices, Leaf asks Estiva ID's `/sign` and
 * `/nip44/*` as before, once for the whole page load.
 *
 * What stays here is Leaf's: its address, its storage, where a lost key is
 * reported, and the hook its {@link KeyGate} reads.
 */
import { useSyncExternalStore } from 'react'
import { deviceKeys, frameTransport, signViaEstivaId, type ComeBack, type DeviceKeys, type FrameHost } from '@estiva-app/identity'
import type { SignedEvent, UnsignedEvent } from '@estiva-app/protocol'
import { waitingOn } from '@estiva-app/platform'
import { ID_CONFIG } from '../config'
import { endSessionSignedOutOfEstivaId, heldToken } from './estivaId'
import { waiting } from '../relay/readsWaiting'

/** Registered apps' addresses: the only pages the signer answers (SPEC §4.3). Everything else signs through Estiva ID. */
const SIGNER_ANSWERS_HOSTS = ['leaf.estiva.app']

const base = (): string => ID_CONFIG?.base ?? ''

const frames: FrameHost = {
  createFrame: () => document.createElement('iframe'),
  appendFrame: (frame) => document.body.appendChild(frame as unknown as HTMLIFrameElement),
  addMessageListener: (listener) => {
    window.addEventListener('message', listener)
    return () => window.removeEventListener('message', listener)
  },
}

type LegacySign = (unsigned: UnsignedEvent, token: string, expectedPubkey?: string) => Promise<SignedEvent>

/** Until `relay/bridge.ts` binds its own (which renews an ended token), Estiva ID's `/sign` with the token given. */
let legacySign: LegacySign = (unsigned, token, expectedPubkey) =>
  signViaEstivaId(unsigned, { base: base(), token, ...(expectedPubkey ? { expectedPubkey } : {}) })

/** `relay/bridge.ts` says how Leaf asks Estiva ID to sign (its token renewal included); the device signer falls back to it. */
export function bindLegacySign(sign: LegacySign): void {
  legacySign = sign
}

const storage = () => {
  try {
    return localStorage
  } catch {
    return undefined
  }
}

/** Loaded here, not at the top: the reporter reads the page and the sign-in when it loads. */
const report = (error: Error): void =>
  void import('../lib/errorReports').then(({ errorReporter }) => errorReporter.report(error, 'error')).catch(() => {})

let made: DeviceKeys | undefined
/** Made on first use, so importing this reads no configuration. */
const keys = (): DeviceKeys => (made ??= sayingItWaits(make()))

/** A read whose signer is being asked again is a read waiting: a page still loading says "Wait a moment…" (PEEKS-26). */
function sayingItWaits(made: DeviceKeys): DeviceKeys {
  let silent = false
  made.subscribe(() => {
    if (made.signerSilent() === silent) return
    silent = !silent
    waiting(silent ? 1 : -1)
  })
  return made
}

const make = (): DeviceKeys =>
  deviceKeys({
    base: base(),
    app: 'leaf',
    signerAnswersHere: () =>
      Boolean(ID_CONFIG) && typeof location !== 'undefined' && SIGNER_ANSWERS_HOSTS.includes(location.hostname),
    frames,
    transport: () => frameTransport(base(), frames),
    userAgent: () => (typeof navigator === 'undefined' ? '' : navigator.userAgent),
    ...(storage() ? { storage: storage() } : {}),
    // Whose sign-in this page holds: the signer's person is compared with it before anything is signed or decrypted.
    pubkey: () => heldToken()?.pubkey,
    signViaEstivaId: (unsigned, token, expectedPubkey) => legacySign(unsigned, token, expectedPubkey),
    // A wait on Estiva ID in the page-open timing: only the requests that go there, never the device's.
    waiting: () => waitingOn('id'),
    onLost: report,
    // The signer did not answer, or this page signs through Estiva ID: never unseen (PEEKS-26).
    onSignerReport: report,
    // Signed out of Estiva ID on this browser: Leaf's own sign-in ends now, and its passkey screen shows (77d13eb4).
    onSignedOut: () => endSessionSignedOutOfEstivaId(),
  })

/** The Continue card's address while no key is open on this browser; `null` otherwise. */
export function useLockedKeyUrl(): string | null {
  return useSyncExternalStore(
    (listener) => keys().subscribe(listener),
    () => keys().lockedUrl(),
    () => null,
  )
}

/** Safari (and every browser on iPhone): the passkey tap runs inside Leaf's frame. */
export const keyOpensInFrame = (): boolean => keys().keyOpensInFrame()

/** The signer page's passkey button, shown in a frame of Leaf's own sign-in screen. */
export const tapFrameUrl = (): string => keys().tapFrameUrl()

/** Signed out from Leaf: the key is expected to be gone, so a later lock is no loss. Only on that click. */
export const forgetKeyAnswered = (): void => keys().forgetKeyAnswered()

/**
 * On Leaf's sign-in screen: with `back`, Leaf goes back by itself once its person signs in again in any app (PEEKS-32).
 * On Safari, a sign-out of Estiva ID also wipes the key in Leaf's frame. Returns the cleanup.
 */
export const checkKeyWhileSignedOut = (back?: ComeBack): (() => void) => keys().checkWhileSignedOut(back)

export const signOnDevice = (unsigned: UnsignedEvent, token: string, expectedPubkey?: string) =>
  keys().sign(unsigned, token, expectedPubkey)
export const encryptOnDevice = (plaintext: string, token: string) => keys().encrypt(plaintext, token)
export const decryptOnDevice = (ciphertext: string, token: string) => keys().decrypt(ciphertext, token)
