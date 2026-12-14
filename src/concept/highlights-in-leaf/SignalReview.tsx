/**
 * CONCEPT, 14 Dec — a signal opened where it was made (a use is its own object, estiva-docs#616; a small core, and each
 * app's own properties on its uses, estiva-docs#618; each side points to the other's conversation, estiva-docs#619).
 * The claim, editable here so a wrong signal stops travelling; Accept when Claude proposed it; where it came from;
 * reactions; every use as a file row; and its history. The type is the header's chip, changed there (ItemPanel).
 */
import { useState } from 'react'
import { IconThumbDown, IconThumbUp } from '@tabler/icons-react'
import { EditableText, IconButton, LinkRow } from '@estiva-app/ui'
import { SourceAsMarked } from './ItemParts'
import { PanelSection, Quiet } from './PanelParts'
import type { Item } from './fixtures'

/** The signal's own view, in place of the full detail, when the item carries its review. */
export function SignalReview({ item, accepted }: { item: Item; accepted: boolean }) {
  const r = item.review
  const [title, setTitle] = useState(item.title)
  const [note, setNote] = useState(item.summary ?? '')
  const [mine, setMine] = useState<'up' | 'down'>()
  if (!r) return null
  const history = accepted && item.markedBy.bot && !item.acceptedBy ? [{ by: 'Miky', what: 'accepted it', ago: 'just now' }, ...r.history] : r.history
  return (
    <div className="flex flex-col gap-6">
      {/* The claim: title and note, editable where it was made. */}
      {/* Pulled out by the field's own inset, so the title's and the note's words start on the sections' line (Miky, 14 Dec). */}
      <div className="-mx-2 flex flex-col gap-2">
        <span className="text-h4 text-text-primary">
          <EditableText label="Title" placeholder="Title" value={title} onCommit={(t) => (setTitle(t.trim() || title), true)} />
        </span>
        <span className="text-body-2 text-text-secondary">
          <EditableText label="Note" placeholder="Add context" multiline value={note} onCommit={(t) => (setNote(t), true)} />
        </span>
        {/* Who marked it and when is History's (Miky, 14 Dec); Accept sits in the header beside Delete. */}
      </div>
      {/* Source (Miky, 14 Dec): one or many, under its own heading as Impact has. */}
      <PanelSection title="Source" count={item.source ? 1 : 0}>
        <SourceAsMarked source={item.source} />
      </PanelSection>
      {/* Impact (Miky, 14 Dec): where it is used, whether it helped, and what the dreaming loop found at each close. */}
      <PanelSection title="Impact" count={r.uses.length}>
        <div className="flex flex-col gap-2">
          {r.uses.length === 0 && <Quiet>Not used anywhere yet</Quiet>}
          {r.uses.map((u) => (
            <div key={u.place} className="flex flex-col gap-1">
              <LinkRow
                link={{
                  state: 'ready',
                  linked: {
                    id: u.place,
                    kind: 'project',
                    title: u.place,
                    href: '#',
                    noun: u.noun,
                    key: [u.app, u.values].filter(Boolean).join(' · '),
                    ...(u.talk ? { conversation: { count: u.talk, href: '#' } } : {}),
                  },
                }}
              />
              <Quiet>{u.verdict ?? 'Still open'}</Quiet>
            </div>
          ))}
        </div>
        {/* Did it help: reactions, as on any message. A "wrong" with its reason goes to whoever marked it. */}
        <span className="flex items-center gap-1">
          <IconButton variant="muted" pressed={mine === 'up'} tooltip="It helped" aria-label="It helped" onClick={() => setMine(mine === 'up' ? undefined : 'up')}>
            <IconThumbUp size={16} stroke={1.5} />
          </IconButton>
          <IconButton variant="muted" pressed={mine === 'down'} tooltip="It did not help" aria-label="It did not help" onClick={() => setMine(mine === 'down' ? undefined : 'down')}>
            <IconThumbDown size={16} stroke={1.5} />
          </IconButton>
          <Quiet>{`${r.right + (mine === 'up' ? 1 : 0)} · ${r.wrong.length + (mine === 'down' ? 1 : 0)}`}</Quiet>
        </span>
        {r.wrong.map((w) => (
          <Quiet key={w.by}>{`${w.by}: “${w.what}” · ${w.ago}`}</Quiet>
        ))}
      </PanelSection>
      <PanelSection title="History">
        <div className="flex flex-col gap-1">
          {history.map((h) => (
            <Quiet key={h.what}>{`${h.by} ${h.what} · ${h.ago}`}</Quiet>
          ))}
        </div>
      </PanelSection>
    </div>
  )
}
