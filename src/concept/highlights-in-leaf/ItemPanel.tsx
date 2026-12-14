/**
 * CONCEPT — a highlight's item opened beside the page, in the comments' place (Miky, 16 Nov: "so it stays in context"),
 * laid out as Peek's panel is (ItemBeside; Katerina, 29 Nov: "it should match how we redesign it in Peek"): the kit's
 * Panel at Overview's width, the word's small chip as its title, ✕ bringing the comments back; the item first (title,
 * byline, words, pickers), then what it asks of you, its details, source and uses, 24px apart (ItemFields and
 * ItemContent, the same files as Peek's); its comments under the kit's labelled divider, each as Leaf draws a reply
 * (the kit's ReplyCard); a comment box at the foot, 12px in, as Peek's panel has it. Never merged.
 */
import { useState } from 'react'
import { IconTrash, IconX } from '@tabler/icons-react'
import { Button, Divider, EditableText, IconButton, InlineChip, Menu, MenuItem, Panel, ReplyCard, RichText, type RichTextRun } from '@estiva-app/ui'
import { CommentBox } from '@estiva-app/ui/editor'
import { whenOf } from '../../home/recent'
import { ItemContent, ItemFields, ItemWords, fromTool } from './ItemDetail'
import { SignalReview } from './SignalReview'
import { MarkChip, WORDS, type MarkWord } from './MarkAs'
import { Quiet } from './PanelParts'
import { CLAUDE, KATERINA, MIKY, type Item, type Person } from './fixtures'

const MINUTE = 60_000

/** The item's own conversation, in the words Peek's panel gives it; an item marked just now has none yet. */
function talkOn(item: Item): { id: string; author: Person; ago: number; text: string }[] {
  if (fromTool(item) || item.id.startsWith('leaf-')) return []
  if (item.word === 'Question') return [{ id: 'c1', author: KATERINA, ago: 120 * MINUTE, text: 'C keeps files where people already look for them. I’d start there.' }, { id: 'c2', author: MIKY, ago: 60 * MINUTE, text: 'B reads better for Bugs: Engineering leads it, everyone reads it.' }]
  if (item.word === 'Blocker') return [{ id: 'c1', author: CLAUDE, ago: 24 * 60 * MINUTE, text: 'Still blocked: I can’t add Katerina to Design until this is done.' }]
  if (item.type === 'journal') return [{ id: 'c1', author: KATERINA, ago: 20 * MINUTE, text: '@Miky why not keep Folders under each team, folded?' }]
  return [{ id: 'c1', author: KATERINA, ago: 20 * MINUTE, text: 'Agreed, I hit this again today.' }]
}

/**
 * A comment's words as Leaf's comments draw them: the kit's RichText, each person named in them a reference it draws as
 * Leaf draws one, the kit's InlineChip, a person's tag, inside the sentence.
 */
function Words({ text }: { text: string }) {
  const inline: RichTextRun[] = text.split(/(@(?:Miky|Katerina|Claude)\b)/).flatMap((part, i): RichTextRun[] =>
    part ? [i % 2 ? { text: part, marks: [], reference: `person:${part.slice(1)}` } : { text: part, marks: [] }] : [],
  )
  return (
    <RichText
      blocks={[{ type: 'paragraph', inline }]}
      renderReference={(reference) => <InlineChip tone="person">{`@${reference.slice('person:'.length)}`}</InlineChip>}
    />
  )
}

/** The item in the comments' place: what it is, the item, its comments and a box for one more. */
/** A signal's view drawn from what the item already says, for every signal no story gave one: no uses yet, its history. */
function reviewOf(item: Item): NonNullable<Item['review']> {
  const by = item.markedBy.name
  const history = [
    ...(item.decidedIn ? [{ by: item.decidedBy?.name ?? 'Miky', what: `answered it with the Decision “${item.decidedIn}”`, ago: item.at }] : []),
    ...(item.acceptedBy ? [{ by: item.acceptedBy.name, what: 'accepted it', ago: item.at }] : []),
    ...(item.changed ? [{ by: item.changed.by, what: item.changed.what, ago: item.changed.ago }] : []),
    ...(item.markedBy.bot && item.summary ? [{ by, what: 'drafted the note', ago: item.at }] : []),
    { by, what: item.markedBy.bot ? 'marked it in a run Miky started' : 'marked it', ago: item.at },
  ]
  return { right: 0, wrong: [], uses: [], history }
}

export function ItemPanel({ item: given, me = 'miky', onClose, onDelete }: { item: Item; me?: string; onClose: () => void; onDelete?: () => void }) {
  // 14 Dec (Miky: "other types … don't reflect what we are discussing"): every signal opens in the signal's own view.
  const item = given.review ? given : { ...given, review: reviewOf(given) }
  const [title, setTitle] = useState(item.title)
  const talk = talkOn(item)
  // When the panel opened: the comments' times are said from it, as the column says them from its read.
  const [now] = useState(() => Date.now())
  // 14 Dec (Miky): one type, in the header, which is also where it is changed.
  const [word, setWord] = useState<MarkWord>(item.word)
  // Claude's mark waits for a person: Accept or Delete, side by side in the header (Miky, 14 Dec: "kind of the same action").
  const [accepted, setAccepted] = useState(!item.markedBy.bot || !!item.acceptedBy)
  const box = <CommentBox people={[]} label={`Comment on this ${word}`} placeholder={`Comment on this ${word}…`} send={async () => ({ accepted: true })} />
  return (
    <Panel
      className="min-h-0 w-96 flex-1"
      // The kind as the small chip, as the comment wears it (Peek's panel, Katerina, 29 Nov).
      title={
        item.review ? (
          // Pulled out by the button's own inset, so the chip starts on the title's line (Miky, 14 Dec).
          <span className="-ml-2 flex">
          <Menu
            trigger={
              <Button variant="muted" size="small" aria-label={`Type: ${word}. Change it`}>
                <MarkChip word={word} />
              </Button>
            }
          >
            {WORDS.map((w) => (
              <MenuItem key={w} label={w} onClick={() => setWord(w)} />
            ))}
          </Menu>
          </span>
        ) : (
          <MarkChip word={item.word} />
        )
      }
      // Steering on the supply side is editing, commenting and deleting (Miky, 8 Dec): Delete sits on the highlight itself.
      actions={
        <span className="flex items-center gap-1">
          {item.review && !accepted && (
            <Button variant="outlined" size="small" onClick={() => setAccepted(true)}>
              Accept
            </Button>
          )}
          <IconButton variant="muted" tooltip="Delete highlight" aria-label="Delete highlight" onClick={onDelete ?? onClose}>
            <IconTrash size={16} stroke={1.5} />
          </IconButton>
          <IconButton variant="muted" tooltip="Close" aria-label="Close" onClick={onClose}>
            <IconX size={16} stroke={1.5} />
          </IconButton>
        </span>
      }
      // The box stays at the panel's foot, 12px in, as Peek's panel has it.
      // 14 Dec (Miky): on the signal's own view the box follows the last comment; it does not hold the panel's foot.
      {...(item.review ? {} : { footer: <div className="p-3">{box}</div> })}
    >
      <div className="flex flex-col gap-6 px-4 pb-6 pt-4">
        {/* 14 Dec: opened where it was made, the panel reviews the signal itself (SignalReview). */}
        {item.review ? (
          <SignalReview item={item} accepted={accepted} />
        ) : (
          <>
            <ItemFields key={item.id} item={item} me={me} title={<span className="text-h4 text-text-primary"><EditableText label="Title" placeholder="Title" value={title} onCommit={(t) => (setTitle(t.trim() || title), true)} /></span>} words={<ItemWords item={item} />} />
            <ItemContent key={`${item.id}-${item.status}`} item={item} me={me} words={false} />
          </>
        )}
      </div>
      {/* Its comments, as Peek's panel opens them: the kit's labelled divider, then the cards 8px apart. */}
      <Divider look="section" label={talk.length ? `Comments · ${talk.length}` : 'Comments'} className="px-4 py-2" />
      <div className="flex flex-col gap-2 px-4 pb-4">
        {talk.length ? (
          talk.map((c) => (
            <ReplyCard key={c.id} id={c.id} author={{ name: c.author.name, ...(c.author.bot ? { bot: true } : {}) }} time={whenOf(now - c.ago, now)} at={now - c.ago} readOnly>
              <Words text={c.text} />
            </ReplyCard>
          ))
        ) : (
          <Quiet>No comments yet</Quiet>
        )}
        {item.review && box}
      </div>
    </Panel>
  )
}
