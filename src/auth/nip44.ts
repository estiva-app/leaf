/**
 * NIP-44 self-encryption with the person's own key, as Ship's `api/nip44.ts` (CRO-8; on the device since PEEKS-7):
 * Leaf holds no key. It asks the signer on the person's device, and Estiva ID's `/nip44/*` only where the device
 * cannot answer (`deviceKeys.ts`). Both encrypt to yourself only (CRO-1).
 *
 * The mute list is the only caller (TOPI-4): Leaf's topics leave out the ones you muted, as Peek's and Ship's do, and
 * Join takes a topic off it. A 401 from Estiva ID renews the session once and asks again, as `/sign` does (AUT-5).
 */
import { Nip44Refused, signedOutOfEstivaId } from '@estiva-app/identity'
import { ID_CONFIG } from '../config'
import { heldToken, renew } from './estivaId'
import { decryptOnDevice, encryptOnDevice } from './deviceKeys'
import { heardFailure } from '../lib/heardFailures'
import { keepPlaintext, plaintextFromCopy } from '../relay/deviceCopy'

/** Refused, by the device or by Estiva ID, with the status Estiva ID's `/nip44/*` gives for the reason. */
export { Nip44Refused as Nip44Error }

async function call<T>(op: 'encrypt' | 'decrypt', run: (token: string) => Promise<T>): Promise<T> {
  try {
    return await asked(run, op)
  } catch (error) {
    // Why, for the report of the failure a screen draws next (34396209): Estiva ID's own limit, or a sign-in that
    // ended. A 400 is a blob that will never decrypt, which is no failure, and is not said.
    if (!(error instanceof Nip44Refused) || error.status !== 400) heardFailure(error, 'id')
    throw error
  }
}

async function asked<T>(run: (token: string) => Promise<T>, op: string): Promise<T> {
  // A wait on Estiva ID is counted in the page-open timing by `deviceKeys`, only when the request goes there.
  const token = heldToken()
  if (!ID_CONFIG || !token) throw new Nip44Refused(401, `/nip44/${op}: no Estiva ID session`)
  try {
    return await run(token.accessToken)
  } catch (error) {
    if (!(error instanceof Nip44Refused) || error.status !== 401) throw error
    // Signed out of Estiva ID on this browser: a new token cannot help, and the sign-in has already ended (77d13eb4).
    if (signedOutOfEstivaId(error)) throw error
    const renewed = await renew()
    if (!renewed) throw error
    return run(renewed)
  }
}

/** Kept in the copy on the device, unless the person signed in changed while the signer was asked: these are the last one's words. */
function keepFor(pubkey: string | undefined, ciphertext: string, plaintext: string): void {
  if (pubkey && heldToken()?.pubkey === pubkey) keepPlaintext(ciphertext, plaintext)
}

export const nip44 = {
  async encrypt(plaintext: string): Promise<string> {
    const pubkey = heldToken()?.pubkey
    const ciphertext = await call('encrypt', (token) => encryptOnDevice(plaintext, token))
    // What this tab writes it never needs to ask to decrypt, as Peek's `encryptBlob`.
    keepFor(pubkey, ciphertext, plaintext)
    return ciphertext
  },
  /** Throws when neither the device nor Estiva ID answered; the caller tells "could not read" from "nothing muted". */
  async decrypt(ciphertext: string): Promise<string> {
    const pubkey = heldToken()?.pubkey
    // The same ciphertext always decrypts to the same text, so one the copy on the device has read asks nobody (LEAFO-4).
    const kept = pubkey ? plaintextFromCopy(ciphertext) : undefined
    if (kept !== undefined) return kept
    const plaintext = await call('decrypt', (token) => decryptOnDevice(ciphertext, token))
    keepFor(pubkey, ciphertext, plaintext)
    return plaintext
  },
}
