import type { ReactNode } from 'react'
import { IconAlertTriangle, IconBulb, IconHandStop, IconHelp, IconSeedling } from '@tabler/icons-react'
import { Chip } from '@estiva-app/ui'

// Concept: Ship's word chip, copied for the prototype (in the package it would be one part both apps use).
const WORDS: Record<string, { label: string; icon: ReactNode; tone: 'info' | 'warning' | 'error' | 'success' }> = {
  idea: { label: 'Idea', icon: <IconSeedling size={10} stroke={2} />, tone: 'success' },
  insight: { label: 'Insight', icon: <IconBulb size={10} stroke={2} />, tone: 'warning' },
  question: { label: 'Question', icon: <IconHelp size={10} stroke={2} />, tone: 'warning' },
  concern: { label: 'Concern', icon: <IconAlertTriangle size={10} stroke={2} />, tone: 'error' },
  blocker: { label: 'Blocker', icon: <IconHandStop size={10} stroke={2} />, tone: 'error' },
}

/** A signal's word as the small chip with its icon, as Ship draws it. */
export function WordChip({ word }: { word: string }) {
  const known = WORDS[word] ?? WORDS.insight!
  return <Chip type={known.tone} size="small" leadingIcon={known.icon} label={known.label} className="shrink-0" />
}
