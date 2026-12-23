import { writeChange as interopWriteChange, type WriteChangeArgs, type WriteChangeResult } from '@estiva-app/interop'
import { heardLostRace } from '../lib/failureReports'

/**
 * Interop's `writeChange`, which every change that follows another goes through: it answers a lost race by writing again
 * after the newer change, so the race itself is no error (LFB-13). One it gives up on is reported here, once: refused
 * each time, or the newer change could not be read. Some of the lines that tell the person report nothing themselves.
 * A block both changed is asked about, which is no failure either.
 */
export async function writeChange(args: WriteChangeArgs): Promise<WriteChangeResult> {
  let lost = false
  try {
    const result = await interopWriteChange({
      ...args,
      publish: async (event) => {
        const answer = await args.publish(event)
        lost = !answer.ok && !!answer.reason?.startsWith('conflict:')
        return answer
      },
    })
    if (lost && !result.ok && 'refused' in result) heardLostRace()
    return result
  } catch (error) {
    if (lost) heardLostRace()
    throw error
  }
}
