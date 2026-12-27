import type { ForeignObject } from '@estiva-app/interop'
import { FILE_KINDS } from '@estiva-app/protocol'
import { useEffect, useEffectEvent, useState } from 'react'
import { readCopiedDocument } from '../document/save'
import { noteFromCopy } from '../document/references'
import { naddrOf } from '../fileAddress'
import { rememberFileTeams } from '../insideLinks'
import { eventsHeld, useCopiedHere } from '../relay/copyReads'
import { createReadAgain, readsAgain } from '../relay/readAgain'
import type { StillRead } from '../folders/copiedTree'

/**
 * The open file as the copy on this device has it, its text included: drawn, and typed in, until the relay has answered
 * (LEAFO-6). `undefined` until the copy has been read, and for a file whose text this browser never read. `d` is the
 * file's own id, which every link to it names.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/leaf-keeps-its-own-copy-as-ship-does-and-a-document-shown-from-it-can-be-typed-in-at-once.md
 */
function useCopiedFile(d: string | null | undefined): ForeignObject | undefined {
  return useCopiedHere(d ?? undefined, async () => {
    const roots = await eventsHeld([{ kinds: [...FILE_KINDS], '#d': [d!] }])
    // One author holds a `d`, as the relay's lookup asks (`fileAddress.ts`): two name no file.
    const [first] = roots
    if (!first || roots.some((root) => root.pubkey !== first.pubkey || root.kind !== first.kind)) throw new Error('not one file')
    const file = await readCopiedDocument(naddrOf(`${first.kind}:${first.pubkey}:${d}`))
    if (!file || file.unreachable) throw new Error('not in the copy')
    noteFromCopy(file)
    // The page is drawn before the tree says which team each file is in (PRI-5).
    if (file.address) rememberFileTeams([{ address: file.address, team: file.scopedTo }])
    return file
  }, { first: true })
}

/** The page's own read of the relay: under way, answered, or given up and why. */
export type PageRead = { loading: boolean; failed?: unknown; retry: () => void }

/**
 * The copy's file in the page's place while `read` is out, and while it failed on the way: it is then made again on its
 * own, `again` meanwhile. None once the relay has answered, whatever it said, and none in a team it no longer gives.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/someone-you-remove-loses-access-at-once.md
 */
export function useCopiedPage(d: string | null | undefined, read: PageRead, stillRead: StillRead): { file?: ForeignObject; again: boolean } {
  const copied = useCopiedFile(d)
  const file = copied && stillRead(copied.folder) ? copied : undefined
  const again = !!file && !read.loading && read.failed !== undefined && readsAgain(read.failed)
  const [retries] = useState(createReadAgain)
  const retry = useEffectEvent(() => read.retry())
  const { failed } = read
  // Stopped with the page, not with each try, so every failure in a row waits longer.
  useEffect(() => () => retries.stop(), [retries, d])
  useEffect(() => {
    if (again) retries.failed(d ?? '', failed, () => retry())
    else if (!read.loading) retries.answered(d ?? '')
  }, [again, retries, d, failed, read.loading])
  return file && (read.loading || again) ? { file, again } : { again: false }
}
