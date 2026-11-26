import { Pencil, Play } from 'lucide-react'
import { useEffect, useRef } from 'react'

import type { Sentence } from '@/features/library/api'
import { usePlayer, usePlayerState } from '@/features/player/PlayerContext'
import { sentenceIndexAt } from '@/features/player/timing'
import { formatDuration } from '@/lib/format'
import { cn } from '@/lib/utils'

import { KaraokeText } from './KaraokeText'

interface TranscriptViewProps {
  sentences: Sentence[]
}

/**
 * The transcript for reading along: the sentence being played is highlighted
 * and its words light up as they are spoken. Click a sentence's time to hear
 * just that sentence; click a word to look it up.
 */
export function TranscriptView({ sentences }: TranscriptViewProps) {
  const player = usePlayer()
  const activeIndex = usePlayerState((state) => sentenceIndexAt(sentences, state.time))
  const playing = usePlayerState((state) => state.playing)
  const rows = useRef<(HTMLLIElement | null)[]>([])

  // Keep the sentence being played in view.
  useEffect(() => {
    if (!playing || activeIndex < 0) return
    rows.current[activeIndex]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [activeIndex, playing])

  return (
    <ol className="grid gap-0.5">
      {sentences.map((sentence, index) => {
        const active = index === activeIndex
        return (
          <li
            key={sentence.id}
            ref={(element) => {
              rows.current[index] = element
            }}
            aria-current={active ? 'true' : undefined}
            // Leaves room for the sticky player when scrolling a sentence into view.
            className={cn(
              'group grid scroll-mt-80 scroll-mb-24 grid-cols-[3.25rem_minmax(0,1fr)_1rem] items-baseline gap-3 rounded-xl px-3 py-1.5 transition-colors duration-200',
              active ? 'bg-card shadow-soft' : 'hover:bg-accent/60',
            )}
          >
            <button
              type="button"
              aria-label={`Play the sentence at ${formatDuration(sentence.start_s)}`}
              onClick={() => player.playRange(sentence.start_s, sentence.end_s)}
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
            {sentence.edited && (
              <Pencil
                className="text-muted-foreground size-3 self-center"
                aria-label="Edited by hand"
              />
            )}
          </li>
        )
      })}
    </ol>
  )
}
