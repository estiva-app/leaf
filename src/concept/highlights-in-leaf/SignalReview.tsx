/**
 * CONCEPT, 14 Dec — a signal opened where it was made (a use is its own object, estiva-docs#616; a small core, and each
 * app's own properties on its uses, estiva-docs#618). The claim, editable here so a wrong signal stops travelling; the
 * few properties a person sorts or acts on; reactions; and every use, its app's own values shown as plain text.
 * Who reads it follows its team, and whoever marked it answers for it: neither is a row.
 */
import { useState } from 'react'
import { IconSparkles, IconThumbDown, IconThumbUp } from '@tabler/icons-react'
import { EditableText, IconButton, Link, Property, Select } from '@estiva-app/ui'
import { WORDS } from './MarkAs'
import { SourceAsMarked } from './ItemParts'
import { PanelSection, Quiet } from './PanelParts'
import type { Item } from './fixtures'

/** The signal's own view, in place of the full detail, when the item carries its review. */
export function SignalReview({ item }: { item: Item }) {
  const r = item.review
  const [title, setTitle] = useState(item.title)
  const [note, setNote] = useState(item.summary ?? '')
  const [edited, setEdited] = useState(false)
  const [word, setWord] = useState<string>(item.word)
  const [state, setState] = useState('Proposed')
  const [mine, setMine] = useState<'up' | 'down'>()
  if (!r) return null
  const commitNote = (t: string) => {
    setNote(t)
    setEdited(true)
    return true
  }
  return (
    <div className="flex flex-col gap-6">
      {/* The claim: title and note, editable where it was made. */}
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
      {/* The few properties a person sorts, filters or acts on. */}
      <div className="flex flex-col gap-2">
        <Property label="Type">
          <Select size="small" fill="wash" className="w-auto self-start" ariaLabel="Type" value={word} onChange={setWord} options={WORDS.map((w) => ({ value: w, label: w }))} />
        </Property>
        <Property label="Status">
          <Select size="small" fill="wash" className="w-auto self-start" ariaLabel="Status" value={state} onChange={setState} options={['Proposed', 'Accepted'].map((s) => ({ value: s, label: s }))} />
        </Property>
        <Quiet>{`Marked by ${item.markedBy.name}, ${item.at}`}</Quiet>
        <SourceAsMarked source={item.source} />
        {/* Is it right: reactions, as on any message. A "wrong" with its reason goes to whoever marked it. */}
        <span className="flex items-center gap-1">
          <IconButton variant="muted" pressed={mine === 'up'} tooltip="Right" aria-label="Right" onClick={() => setMine(mine === 'up' ? undefined : 'up')}>
            <IconThumbUp size={16} stroke={1.5} />
          </IconButton>
          <IconButton variant="muted" pressed={mine === 'down'} tooltip="Wrong" aria-label="Wrong" onClick={() => setMine(mine === 'down' ? undefined : 'down')}>
            <IconThumbDown size={16} stroke={1.5} />
          </IconButton>
          <Quiet>{`${r.right + (mine === 'up' ? 1 : 0)} · ${r.wrong.length + (mine === 'down' ? 1 : 0)}`}</Quiet>
        </span>
        {r.wrong.map((w) => (
          <Quiet key={w.by}>{`${w.by} says it is wrong: “${w.what}” · ${w.ago}`}</Quiet>
        ))}
      </div>
      {/* Where it is used: each use, with its app's own values as plain text. */}
      <PanelSection title="Used in" count={r.uses.length}>
        <div className="flex flex-col gap-1">
          {r.uses.map((u) => (
            <span key={u.place} className="flex items-center justify-between gap-3">
              <Link href="#" variant="quiet">
                {u.place}
              </Link>
              {/* A use's own conversation stays there; here, its count (estiva-docs#619). */}
              <Quiet>{[u.app, u.values, u.talk && `${u.talk} ${u.talk === 1 ? 'comment' : 'comments'}`].filter(Boolean).join(' · ')}</Quiet>
            </span>
          ))}
        </div>
      </PanelSection>
    </div>
  )
}
