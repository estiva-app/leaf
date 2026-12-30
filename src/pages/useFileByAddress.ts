import { useCallback, useEffect, useRef, useState } from 'react'
import type { ForeignObject } from '@estiva-app/interop'
import { readDocument } from '../document/save'
import { useReadOnAppsChanged } from '../relay/followApps'
import { answeredAgain } from '../relay/readsWaiting'

/** What reading one file by its address came to. */
export type FileRead = {
  file: ForeignObject | null
  loading: boolean
  /**
   * Why the read gave up, when it did: a server still busy after the minute's wait, the limit past its wait, no
   * network. Absent when it answered, with the file or with nothing (gone, not this person's to read, never there):
   * the page says those apart, since trying again helps only the first (SHIPP-7).
   */
  failed?: { reason: unknown }
  /** Read it again, the failed page's Try again. */
  retry: () => void
}

/**
 * A file opened by its `/o/<naddr>` address, or another app's path, that no listing holds: an issue whose project row was never opened, or
 * one reloaded on its own page. Read by its address once the tree has been read without it; `naddr` is null while
 * the tree still holds the file or is still reading.
 */
export function useFileByAddress(naddr: string | null): FileRead {
  const [read, setRead] = useState<{ naddr: string; tries: number; file: ForeignObject | null; failed?: { reason: unknown } } | null>(null)
  const [tries, setTries] = useState(0)
  const retry = useCallback(() => setTries((n) => n + 1), [])
  // The read shown last: one asked before it that lands after it is out of date.
  const turn = useRef({ asked: 0, shown: 0 })
  useEffect(() => {
    if (!naddr) return
    let live = true
    const mine = (turn.current.asked += 1)
    const isNewest = () => live && mine > turn.current.shown
    answeredAgain()
    void readDocument(naddr).then(
      (file) => {
        if (!isNewest()) return
        turn.current.shown = mine
        setRead({ naddr, tries, file })
      },
      (reason: unknown) => {
        if (isNewest()) setRead({ naddr, tries, file: null, failed: { reason } })
      },
    )
    return () => {
      live = false
    }
  }, [naddr, tries])
  // An app changed (ANE-4): the page is drawn with it once the file is read again, and stays as it is until then.
  const now = useRef({ naddr, tries })
  useEffect(() => {
    now.current = { naddr, tries }
  }, [naddr, tries])
  useReadOnAppsChanged(
    useCallback(async () => {
      if (!naddr) return
      const mine = (turn.current.asked += 1)
      const file = await readDocument(naddr)
      if (now.current.naddr !== naddr || mine < turn.current.shown) return
      turn.current.shown = mine
      setRead({ naddr, tries: now.current.tries, file })
    }, [naddr]),
  )
  if (!naddr) return { file: null, loading: false, retry }
  if (read?.naddr !== naddr || read.tries !== tries) return { file: null, loading: true, retry }
  return read.failed ? { file: null, loading: false, failed: read.failed, retry } : { file: read.file, loading: false, retry }
}
