import type { StorybookConfig } from '@storybook/react-vite'
import type { Plugin } from 'vite'
import { NOTE_HIGHLIGHT } from '../src/concept/private-shared-secret/noteColours'

/*
  Concept (Private, Shared, Secret), this branch only: the kit's DocumentEditor draws its selection toolbar with one
  action, Comment. The prototype needs a second one beside it, Private note, without forking the kit, so the kit's
  editor takes an extra `conceptSelectionActions` prop here, appended after Comment. Never merged.
*/
function conceptSelectionActions(): Plugin {
  return {
    name: 'concept-selection-actions',
    enforce: 'pre',
    transform(code, id) {
      if (!id.includes('@estiva-app/ui/dist/editor.js')) return null
      const start = code.indexOf('function DocumentEditor(')
      if (start < 0) return null
      const head = code.indexOf('  extensions = []\n}) {', start)
      const tail = code.indexOf('onCommentOnSelection(anchor);\n            }\n          }\n        ] : []', start)
      if (head < 0 || tail < 0) throw new Error('concept-selection-actions: the kit changed shape')
      const close = code.indexOf('] : []', tail)
      const withActions =
        code.slice(0, head) +
        '  extensions = [],\n  conceptSelectionActions = []\n}) {' +
        code.slice(head + '  extensions = []\n}) {'.length, close) +
        ', ...conceptSelectionActions] : []' +
        code.slice(close + '] : []'.length)
      // A private note's words in the note's colour, not a comment's (Miky, 2 December); the classes are NOTE_HIGHLIGHT's in notes.tsx.
      const pick = 'class: anchor.id === active ? COMMENT_HIGHLIGHT_CLASSES.active : COMMENT_HIGHLIGHT_CLASSES.rest'
      if (!withActions.includes(pick)) throw new Error('concept-selection-actions: the highlight changed shape')
      return withActions.replace(
        pick,
        `class: anchor.private ? (anchor.id === active ? ${JSON.stringify(NOTE_HIGHLIGHT.active)} : ${JSON.stringify(NOTE_HIGHLIGHT.rest)}) : anchor.id === active ? COMMENT_HIGHLIGHT_CLASSES.active : COMMENT_HIGHLIGHT_CLASSES.rest`,
      )
    },
  }
}

const config: StorybookConfig = {
  framework: '@storybook/react-vite',
  stories: ['../src/concept/**/*.mdx', '../src/**/*.stories.@(ts|tsx)'],
  addons: ['@storybook/addon-docs'],
  viteFinal: async (vite) => ({
    ...vite,
    plugins: [...(vite.plugins ?? []), conceptSelectionActions()],
    optimizeDeps: { ...vite.optimizeDeps, exclude: [...(vite.optimizeDeps?.exclude ?? []), '@estiva-app/ui'] },
  }),
}

export default config
