import { useState, type ReactNode } from 'react'
import { IconPlus, IconX } from '@tabler/icons-react'
import { Button, Card, IconButton, MetaText, ScrollArea, SearchInput, Select } from '@estiva-app/ui'
import { WordChip } from './WordChip'
import type { Place, Signal } from './model'

/**
 * Concept (Miky, 15 Dec): **New here.** The Signals sidebar, one part any editor opens beside its page: Ship's
 * documents and a Leaf page alike. It would live in estiva-ui; the prototype draws it in each app.
 *
 * - It opens on the signals of the place the page belongs to (a project, an Initiative, a topic), and switches to any
 *   other.
 * - Search looks through every signal you can read; one the place does not list yet has **Add**, which adds it there.
 * - Drag a signal onto the page, or press it to put it at the end. The page keeps a link, so the card stays live.
 */
export interface SignalsSidebarProps {
  signals: Signal[]
  places: Place[]
  place: string
  onPlace: (id: string) => void
  /** Adds a signal search found to the place shown. */
  onAdd: (id: string) => void
  /** Whether this page already holds a link to it. */
  onPage: (id: string) => boolean
  onPick: (id: string) => void
  onDrag: (id: string | null) => void
  onClose: () => void
}

/** Where a signal's link points: a stand-in until a signal has its own address on every app. */
export const signalHref = (id: string) => `#signal-${id}`

const KIND: Record<Place['kind'], string> = { project: 'Project', initiative: 'Initiative', topic: 'Topic' }

/** One signal in a list: its word, its title, who marked it and where; anything else at its end. */
export function SignalCard({ signal, end, selected, onPress, compact }: { signal: Signal; end?: ReactNode; selected?: boolean; onPress?: () => void; compact?: boolean }) {
  return (
    <Card fill="surface" hover="hairline" selected={selected} {...(onPress ? { onPress } : {})} className="flex flex-col gap-1.5 p-3" aria-label={signal.title}>
      <span className="flex items-center justify-between gap-2">
        <WordChip word={signal.word} />
        {end}
      </span>
      <span className="text-body-2-strong text-text-primary">{signal.title}</span>
      {!compact && signal.quote && <span className="line-clamp-2 text-body-2 text-text-secondary">{`“${signal.quote}”`}</span>}
      <span className="min-w-0 truncate">
        <MetaText tone="muted">{`${signal.by} · ${signal.where}`}</MetaText>
      </span>
    </Card>
  )
}

/** The Signals sidebar beside a page: a place's signals, search across all, drag or press one onto the page. */
export function SignalsSidebar({ signals, places, place, onPlace, onAdd, onPage, onPick, onDrag, onClose }: SignalsSidebarProps) {
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const listed = (s: Signal) => s.places.includes(place) && !s.removed?.includes(place)
  const shown = q ? signals.filter((s) => `${s.title} ${s.quote ?? ''} ${s.by}`.toLowerCase().includes(q)) : signals.filter(listed)
  // What is not on the page yet comes first: that is what you are looking for.
  const ordered = [...shown].sort((a, b) => Number(onPage(a.id)) - Number(onPage(b.id)))
  const placeName = places.find((x) => x.id === place)?.title ?? ''

  return (
    <aside aria-label="Signals" className="flex w-80 shrink-0 flex-col border-l border-border-default">
      <div className="flex flex-col gap-2 px-4 pb-3 pt-4">
        <div className="flex items-center justify-between">
          <span className="text-h4 text-text-primary">Signals</span>
          <IconButton variant="muted" tooltip="Close" aria-label="Close signals" onClick={onClose}>
            <IconX size={16} stroke={1.5} />
          </IconButton>
        </div>
        <Select size="small" fill="wash" ariaLabel="Signals of" value={place} onChange={onPlace} options={places.map((x) => ({ value: x.id, label: `${KIND[x.kind]} · ${x.title}` }))} />
        <SearchInput placeholder="Search all signals" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <ScrollArea className="min-h-0 flex-1" contentClassName="flex flex-col gap-2 px-4 pb-4">
        {ordered.length === 0 && <MetaText tone="muted">{q ? 'No signal matches.' : `${placeName} lists no signals yet. Search finds one to add.`}</MetaText>}
        {ordered.map((s) => {
          const here = onPage(s.id)
          const end = !listed(s) ? (
            <Button variant="outlined" size="small" leadingIcon={<IconPlus size={14} stroke={1.5} />} onClick={() => onAdd(s.id)}>
              Add
            </Button>
          ) : here ? (
            <MetaText tone="muted">On this page</MetaText>
          ) : undefined
          return (
            // A signal is dragged as a link onto the page: the paper reads its id and draws the card.
            <div key={s.id} draggable onDragStart={(e) => (e.dataTransfer.setData('text/plain', s.title), e.dataTransfer.setData('text/html', `<p><a href="${signalHref(s.id)}">${s.title}</a></p>`), onDrag(s.id))} onDragEnd={() => onDrag(null)} className="cursor-grab">
              <SignalCard signal={s} end={end} compact {...(listed(s) ? { onPress: () => onPick(s.id) } : {})} />
            </div>
          )
        })}
      </ScrollArea>
    </aside>
  )
}
