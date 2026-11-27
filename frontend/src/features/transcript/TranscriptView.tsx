import { Flag, Pencil, Play } from 'lucide-react'
import { useEffect, useRef } from 'react'

import type { Sentence } from '@/features/library/api'
import { usePlayer, usePlayerState } from '@/features/player/PlayerContext'
import { sentenceIndexAt } from '@/features/player/timing'
import { formatDuration } from '@/lib/format'
import { cn } from '@/lib/utils'

import { KaraokeText } from './KaraokeText'

const LEAD_IN_SECONDS = 0.05

interface TranscriptViewProps {
  sentences: Sentence[]
  /** Sentences marked as hard (listening cycle). */
  flaggedIds?: ReadonlySet<number>
  /** When given, each sentence gets a button to mark or unmark it as hard. */
  onToggleFlag?: (sentenceId: number) => void
}

/**
 * The transcript for reading along: the sentence being played is highlighted
 * and its words light up as they are spoken. Click a sentence's time to play
 * from that sentence onwards; click a word to look it up. (To hear one
 * sentence on its own, use "replay" or "repeat" in the player.)
 */
export function TranscriptView({ sentences, flaggedIds, onToggleFlag }: TranscriptViewProps) {
  const player = usePlayer()
  const activeIndex = usePlayerState((state) => sentenceIndexAt(sentences, state.time))
  const playing = usePlayerState((state) => state.playing)
  const rows = useRef<(HTMLLIElement | null)[]>([])

  /** Start playing at a sentence and carry on through the ones after it. */
  const playFrom = (sentence: Sentence) => {
    // Forget any single-sentence playback, or it would stop at that sentence's end.
    player.clearRange()
    // Begin a touch early so the first syllable is not clipped.
    player.seek(Math.max(sentence.start_s - LEAD_IN_SECONDS, 0))
    player.play()
  }

  // Keep the sentence being played in view.
  useEffect(() => {
    if (!playing || activeIndex < 0) return
    rows.current[activeIndex]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [activeIndex, playing])

  return (
    <ol className="grid gap-0.5">
      {sentences.map((sentence, index) => {
        const active = index === activeIndex
        const flagged = flaggedIds?.has(sentence.id) ?? false
        return (
          <li
            key={sentence.id}
            ref={(element) => {
              rows.current[index] = element
            }}
            aria-current={active ? 'true' : undefined}
            // Leaves room for the sticky player when scrolling a sentence into view.
            className={cn(
              'group grid scroll-mt-80 scroll-mb-24 grid-cols-[3.25rem_minmax(0,1fr)_1.75rem] items-baseline gap-3 rounded-xl px-3 py-1.5 transition-colors duration-200',
              active ? 'bg-card shadow-soft' : 'hover:bg-accent/60',
              // A bar on the left marks hard sentences, so it is not colour alone.
              flagged && 'shadow-[inset_3px_0_0_var(--warning)]',
            )}
          >
            <button
              type="button"
              aria-label={`Play from the sentence at ${formatDuration(sentence.start_s)}`}
              onClick={() => playFrom(sentence)}
              className={cn(
                'relative rounded text-left text-xs tabular-nums',
                active ? 'text-lake font-medium' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <span className="group-hover:opacity-0">{formatDuration(sentence.start_s)}</span>
              <Play
                className="absolute top-1/2 left-0 size-3.5 -translate-y-1/2 fill-current opacity-0 group-hover:opacity-100"
                aria-hidden="true"
              />
            </button>
            <span className="transcript" lang="fi">
              <KaraokeText sentence={sentence} active={active && playing} lookup />
            </span>
            {onToggleFlag ? (
              <button
                type="button"
                aria-pressed={flagged}
                aria-label={flagged ? 'Unmark as hard' : 'Mark as hard'}
                onClick={() => onToggleFlag(sentence.id)}
                className={cn(
                  'flex size-7 items-center justify-center self-center rounded-md transition-colors',
                  flagged
                    ? 'text-warning'
                    : 'text-muted-foreground hover:text-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100',
                )}
              >
                <Flag className={cn('size-4', flagged && 'fill-current')} />
              </button>
            ) : (
              sentence.edited && (
                <Pencil
                  className="text-muted-foreground size-3 self-center"
                  aria-label="Edited by hand"
                />
              )
            )}
          </li>
        )
      })}
    </ol>
  )
}
