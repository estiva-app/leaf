import { failureReasonOf, retryDelayMs } from '@estiva-app/platform'
import { RelayBusyError } from '@estiva-app/protocol'

/** The signer on the device did not answer: the relay was never asked (PEEKS-26). */
const signerNoAnswer = (error: unknown): boolean => error instanceof Error && error.name === 'SignerNoAnswer'

/** Whether a failed read says nothing of who may read: what is on screen stays. A network error may hide a refusal. */
export const keepsWhatWasRead = (error: unknown): boolean => error instanceof RelayBusyError || signerNoAnswer(error)

/**
 * Whether a failed read is asked again on its own: it failed on the way (the network dropped, a server did not
 * answer or asked to wait), not because the relay refused this reader. A refusal answers the same way next time,
 * and under someone-you-remove-loses-access-at-once its files go at once rather than wait for a retry (c8260d1f).
 */
export function readsAgain(error: unknown): boolean {
  if (signerNoAnswer(error)) return true
  const reason = failureReasonOf(error)
  return reason === 'not-reached' || reason === 'relay-busy' || reason === 'told-to-wait' || reason === 'id-told-to-wait'
}

/** Reads asked again after they failed on the way, each on its own backoff (5 s doubling to a minute), by key. */
export interface ReadAgain {
  /** After `key`'s read failed with `error`: `run` once its wait is over, when the failure is one worth asking again. Whether it will. */
  failed(key: string, error: unknown, run: () => void): boolean
  /** `key`'s read answered: its next failure waits the shortest time again. */
  answered(key: string): void
  /** Stop every wait: the screen that asked is gone. */
  stop(): void
}

/** {@link ReadAgain}, on the shared backoff Peek's team reads use (`retryDelayMs`). */
export function createReadAgain(): ReadAgain {
  const waits = new Map<string, { failures: number; timer?: ReturnType<typeof setTimeout> }>()
  return {
    failed(key, error, run) {
      if (!readsAgain(error)) return false
      const wait = waits.get(key) ?? { failures: 0 }
      wait.failures += 1
      clearTimeout(wait.timer)
      wait.timer = setTimeout(() => {
        wait.timer = undefined
        run()
      }, retryDelayMs(wait.failures, error))
      waits.set(key, wait)
      return true
    },
    answered(key) {
      clearTimeout(waits.get(key)?.timer)
      waits.delete(key)
    },
    stop() {
      for (const wait of waits.values()) clearTimeout(wait.timer)
      waits.clear()
    },
  }
}
