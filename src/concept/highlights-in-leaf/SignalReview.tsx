/**
 * CONCEPT, 14 Dec — a signal opened where it was made: the supply side (Miky chose B, estiva-docs#616). The claim and
 * how it was made, correctable here so a wrong signal stops travelling; whether readers find it right; and every place
 * that uses it, each with its own answer there. What a place does with it lives on that place's use, not here.
 */
import { useState } from 'react'
import { IconSparkles, IconThumbDown, IconThumbUp } from '@tabler/icons-react'
import { EditableText, IconButton, Link, Property, Select } from '@estiva-app/ui'
import { WORDS } from './MarkAs'
import { SourceAsMarked } from './ItemParts'
import { PanelSection, Quiet } from './PanelParts'
import type { Item } from './fixtures'

/** The supply-side review, in place of the full detail, when the item carries its review. */
export function SignalReview({ item }: { item: Item }) {
  const r = item.review
  const [title, setTitle] = useState(item.title)
  const [note, setNote] = useState(item.summary ?? '')
  const [edited, setEdited] = useState(false)
  const [word, setWord] = useState<string>(item.word)
  const [mine, setMine] = useState<'up' | 'down'>()
  if (!r) return null
  const keeper = item.markedBy.bot ? 'Miky, who started the run' : item.markedBy.name
  const commitNote = (t: string) => {
    setNote(t)
    setEdited(true)
    return true
  }
  return (
    <div className="flex flex-col gap-6">
      {/* What it claims: title and note, editable here, where it was made. */}
      <div className="flex flex-col gap-2">
        <span className="text-h4 text-text-primary">
          <EditableText label="Title" placeholder="Title" value={title} onCommit={(t) => (setTitle(t.trim() || title), true)} />
        </span>
        <span className="text-body-2 text-text-secondary">
          <EditableText label="Note" placeholder="Add context" multiline value={note} onCommit={commitNote} />
        </span>
        {item.markedBy.bot && note && !edited && (
          <span className="inline-flex items-center gap-1">
            <IconSparkles size={12} stroke={1.5} className="shrink-0 text-text-muted" />
            <Quiet>{`Drafted by ${item.markedBy.name} when it marked this`}</Quiet>
          </span>
        )}
      </div>
      {/* How it was made: what travels with it to every place that uses it. Fix it here and every use sees the fix. */}
      <PanelSection title="How it was made">
        <div className="flex flex-col gap-2">
          <Property label="Type">
            <Select size="small" fill="wash" className="w-auto self-start" ariaLabel="Type" value={word} onChange={setWord} options={WORDS.map((w) => ({ value: w, label: w }))} />
          </Property>
          <Property label="Marked by" className="items-start">
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-caption text-text-primary">{`${item.markedBy.name}, ${item.at}`}</span>
              {item.why && <Quiet>{item.why}</Quiet>}
            </span>
          </Property>
          <Property label="Keeps it true">
            <span className="text-caption text-text-primary">{keeper}</span>
          </Property>
          <Property label="Readers">
            <span className="text-caption text-text-primary">{`Everyone in ${item.team}`}</span>
          </Property>
        </div>
        <SourceAsMarked source={item.source} />
      </PanelSection>
      {/* Is the claim right: readers' answer, which goes to whoever keeps it true. */}
      <PanelSection title="Is it right?">
        <div className="flex flex-col gap-2">
          <span className="flex items-center gap-1">
            <IconButton variant="muted" pressed={mine === 'up'} tooltip="Right" aria-label="Right" onClick={() => setMine(mine === 'up' ? undefined : 'up')}>
              <IconThumbUp size={16} stroke={1.5} />
            </IconButton>
            <IconButton variant="muted" pressed={mine === 'down'} tooltip="Wrong" aria-label="Wrong" onClick={() => setMine(mine === 'down' ? undefined : 'down')}>
              <IconThumbDown size={16} stroke={1.5} />
            </IconButton>
            <Quiet>{`${r.right + (mine === 'up' ? 1 : 0)} right · ${r.wrong.length + (mine === 'down' ? 1 : 0)} wrong`}</Quiet>
          </span>
          {r.wrong.map((w) => (
            <Quiet key={w.by}>{`${w.by}: “${w.what}” · ${w.ago}`}</Quiet>
          ))}
        </div>
      </PanelSection>
      {/* Where it is used: each place's own use, by name, only those you can read. */}
      <PanelSection title="Used in" count={r.uses.length}>
        <div className="flex flex-col gap-1">
          {r.uses.map((u) => (
            <span key={u.place} className="flex items-center justify-between gap-3">
              <Link href="#" variant="quiet">
                {u.place}
              </Link>
              <Quiet>{[u.app, u.status, u.severity].filter(Boolean).join(' · ')}</Quiet>
            </span>
          ))}
        </div>
      </PanelSection>
      <PanelSection title="History">
        <div className="flex flex-col gap-1">
          {r.history.map((h) => (
            <Quiet key={h.what}>{`${h.by} ${h.what} · ${h.ago}`}</Quiet>
          ))}
        </div>
      </PanelSection>
    </div>
  )
}
