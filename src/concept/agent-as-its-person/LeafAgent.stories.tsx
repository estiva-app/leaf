import type { ComponentType } from 'react'
import type { Decorator, Meta, StoryObj } from '@storybook/react-vite'
import { KATERINA } from '../../pages/fixtures/shipFiles'
import { CONCEPT_TWINS } from '../agentTwins'
import fileMeta from '../../pages/FilePage.stories'
import topicMeta from '../../pages/TopicPage.stories'
import columnMeta from '../../comments/CommentsColumn.stories'

/*
  Prototype: concept/agent-as-its-person (issue 7d1eccd7, 9 December). Leaf's own stories, as they are on main, with
  one change: what Ravi Mehta's key did there (the fixtures' second person) was done by Ravi's Claude, so it is drawn
  as Ravi with the agent mark and a ✦. Ana Duarte is reading: her own comments and edits have no mark.
*/

/** Ravi's Claude, drawn as Ravi, for the story it wraps; cleared after, so no other story draws it. */
const asRavisClaude: Decorator = (Story) => {
  CONCEPT_TWINS[KATERINA] = { name: 'Ravi Mehta', agent: { name: 'Claude (steered by Ravi Mehta)' } }
  return <Story />
}

const meta = {
  title: 'Prototype/Agent as its person/Leaf',
  parameters: { layout: 'fullscreen' },
} satisfies Meta

export default meta
type Story = StoryObj

/** A page's comments: Ravi's Claude's comments and its reply read "Ravi Mehta ✦" with Ravi's face and the mark; Ana's own have none. Point at either to name the agent. */
export const Comments: Story = {
  name: 'Page: comments',
  render: columnMeta.component as never,
  beforeEach: columnMeta.beforeEach,
  decorators: [asRavisClaude, ...(columnMeta.decorators ?? [])],
}

/** A Leaf page: "Edited 2 hours ago by Ravi Mehta ✦" under its name, and the comments column beside it. */
export const LastEdited: Story = {
  name: 'Page: last edited',
  render: (args) => {
    const Page = fileMeta.component as unknown as ComponentType<Record<string, unknown>>
    return <Page {...fileMeta.args} {...args} />
  },
  beforeEach: (ctx) => fileMeta.beforeEach?.({ ...ctx, args: { ...fileMeta.args, ...ctx.args } } as never),
  decorators: [asRavisClaude, ...(fileMeta.decorators ?? [])],
}

/** An initiative's rows: the page Ravi's Claude changed last shows Ravi's face with the mark (16 px). Owners keep today's look: an owner is the assignee case, stage 3. */
export const TopicRows: Story = {
  name: 'Initiative: rows',
  render: (args) => {
    const View = topicMeta.component as unknown as ComponentType<Record<string, unknown>>
    // The launch plan was last changed by Ravi's Claude, not by Ana as in the story on main.
    const state = topicMeta.args.state
    const files = typeof state.files === 'string' ? state.files : { ...state.files, live: state.files.live.map((file) => (file.kind === 30842 ? { ...file, changedBy: KATERINA } : file)) }
    return <View {...topicMeta.args} state={{ ...state, files }} {...args} />
  },
  decorators: [asRavisClaude, ...(topicMeta.decorators ?? [])],
}
