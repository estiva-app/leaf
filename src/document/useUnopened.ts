import { useCallback, useEffect, useMemo, useState } from 'react'
import { fileContext, isUnopenedHighlight } from '@estiva-app/conversation'
import { markRead, readMarkers, readMarkersHeld } from '../relay/readState'
import type { PageHighlight } from './pageHighlights'

/**
 * Which of an agent's highlights on a page this person has not opened yet (§11.1, HIGH-4): drawn fainter until opened,
 * so a run's marks read as suggestions to look at, and the person's own and their colleagues' as marked. Read state is
 * read only on a page holding an agent's mark, once for the marks it holds, and again when a new one arrives. Opening one
 * marks it read (its file marker, §11.6), here at once and on the relay with the tab's next publish.
 */
export function useUnopened(highlights: readonly PageHighlight[], isAgent: (pubkey: string) => boolean): { unopened: ReadonlySet<string>; opened: (address: string) => void } {
  const agents = useMemo(() => highlights.filter((h) => isAgent(h.author)), [highlights, isAgent])
  // The marks asked about, as one key: a reword or a move redraws the page but asks nothing new.
  const asked = agents.map((h) => `${h.address}@${h.createdAt}`).join(' ')
  const [unopened, setUnopened] = useState<ReadonlySet<string>>(() => new Set())
  // Opened in this tab: never drawn fainter again, whatever an older read answers.
  const [seen, setSeen] = useState<ReadonlySet<string>>(() => new Set())
  useEffect(() => {
    if (!asked) return
    let live = true
    let answered = false
    const judge = (merged: Record<string, number> | null, relay: boolean) => {
      // Not judged on a guess: a read that could not see every slot leaves what was drawn.
      if (!live || !merged || (answered && !relay)) return
      answered ||= relay
      setUnopened(new Set(agents.filter((h) => isUnopenedHighlight(merged, h)).map((h) => h.address)))
    }
    // As the copy on this device last had it, until the relay answers (LEAFO-6).
    void readMarkersHeld().then((merged) => judge(merged, false))
    void readMarkers().then((merged) => judge(merged, true))
    return () => {
      live = false
    }
    // `agents` is read through `asked`, its key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked])
  const opened = useCallback((address: string) => {
    markRead([fileContext(address)])
    setSeen((was) => (was.has(address) ? was : new Set([...was, address])))
  }, [])
  const now = useMemo(() => new Set([...unopened].filter((a) => !seen.has(a))), [unopened, seen])
  return { unopened: now, opened }
}
