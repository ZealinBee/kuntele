import { ArrowRight, Play, Square } from 'lucide-react'
import { useMemo, useState } from 'react'

import { Kbd } from '@/components/Kbd'
import { Button } from '@/components/ui/button'
import type { ClipDetail } from '@/features/library/api'
import { usePlayer, usePlayerState } from '@/features/player/PlayerContext'
import { Waveform } from '@/features/player/Waveform'
import { formatDuration } from '@/lib/format'
import { useShortcut } from '@/lib/shortcuts'
import { cn } from '@/lib/utils'

import { EXCERPT_MINUTES, sentencesInExcerpt, snapExcerpt, type Excerpt } from './excerpt'

/** A clip no longer than this is simply worked through whole. */
const SHORT_CLIP_SECONDS = 90
/** The length suggested for longer clips, in minutes. */
const DEFAULT_MINUTES = 2

interface CycleSetupProps {
  clip: ClipDetail
  /** Where the last finished cycle on this clip ended (0 if none, or if it reached the end). */
  suggestedStart: number
  starting: boolean
  onStart: (excerpt: Excerpt) => void
  onCancel: () => void
}

/**
 * Before a listening cycle: choose how much of the clip to work on, and where
 * it starts. The choice snaps to whole sentences. Must be inside a <PlayerProvider>.
 */
export function CycleSetup({ clip, suggestedStart, starting, onStart, onCancel }: CycleSetupProps) {
  const player = usePlayer()
  const playing = usePlayerState((state) => state.playing)
  const duration = clip.duration_s ?? 0
  const lengths = EXCERPT_MINUTES.filter((minutes) => minutes * 60 < duration)

  // The length in minutes; null means the whole clip.
  const [minutes, setMinutes] = useState<number | null>(
    duration <= SHORT_CLIP_SECONDS || lengths.length === 0
      ? null
      : lengths.includes(DEFAULT_MINUTES)
        ? DEFAULT_MINUTES
        : lengths[0],
  )
  const [start, setStart] = useState(suggestedStart)

  const excerpt = useMemo(
    () =>
      minutes === null
        ? { start_s: 0, end_s: duration }
        : snapExcerpt(clip.sentences, start, minutes * 60, duration),
    [clip.sentences, start, minutes, duration],
  )
  const sentenceCount = sentencesInExcerpt(clip.sentences, excerpt).length
  const whole = minutes === null

  const preview = () => {
    if (playing) player.pause()
    else player.playRange(excerpt.start_s, excerpt.end_s, { exact: true })
  }
  const begin = () => {
    if (starting) return
    player.pause()
    onStart(excerpt)
  }

  useShortcut('enter', begin, { description: 'Start the cycle', group: 'Listening cycle' })
  useShortcut('space', preview, { description: 'Play the excerpt', group: 'Listening cycle' })

  return (
    <div className="grid grid-cols-1 gap-8">
      <header>
        <p className="eyebrow mb-2">Kuuntelukierros</p>
        <h1 className="text-3xl leading-tight">{clip.title}</h1>
      </header>

      <section className="bg-card shadow-soft grid grid-cols-1 gap-7 rounded-2xl border p-6 md:p-8">
        <div>
          <h2 className="text-2xl">How much do you want to work on?</h2>
          <p className="text-muted-foreground mt-2 max-w-prose text-[15px] leading-relaxed">
            A cycle goes over the same audio five times, so a few minutes is plenty. The clip is{' '}
            {formatDuration(duration)} long.
          </p>
        </div>

        <div role="radiogroup" aria-label="Length of the excerpt" className="flex flex-wrap gap-2">
          {lengths.map((option) => (
            <LengthOption
              key={option}
              selected={minutes === option}
              onSelect={() => setMinutes(option)}
              label={`${option} min`}
            />
          ))}
          <LengthOption
            selected={whole}
            onSelect={() => setMinutes(null)}
            label={`Whole clip (${formatDuration(duration)})`}
          />
        </div>

        <div className="grid grid-cols-1 gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <p className="text-sm font-medium">
              {whole ? 'The whole clip' : 'Where it starts'}
            </p>
            {!whole && (
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="xs" onClick={() => setStart(0)}>
                  From the beginning
                </Button>
                {suggestedStart > 0 && (
                  <Button variant="outline" size="xs" onClick={() => setStart(suggestedStart)}>
                    Where I left off ({formatDuration(suggestedStart)})
                  </Button>
                )}
              </div>
            )}
          </div>
          <Waveform
            clipId={clip.id}
            duration={duration}
            // The sentences are not drawn here: only the chosen stretch matters.
            sentences={NO_SENTENCES}
            selection={{ start: excerpt.start_s, end: excerpt.end_s }}
            onPick={whole ? undefined : setStart}
          />
          {!whole && (
            <p className="text-muted-foreground text-sm">
              Click the waveform to move the start. It snaps to the nearest sentence.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t pt-6">
          <p className="text-sm" aria-live="polite">
            <span className="font-medium tabular-nums">
              {formatDuration(excerpt.start_s)} – {formatDuration(excerpt.end_s)}
            </span>
            <span className="text-muted-foreground">
              {' '}
              · {formatDuration(excerpt.end_s - excerpt.start_s)} · {sentenceCount}{' '}
              {sentenceCount === 1 ? 'sentence' : 'sentences'}
            </span>
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" onClick={onCancel}>
              Cancel
            </Button>
            <Button variant="outline" onClick={preview}>
              {playing ? <Square className="fill-current" /> : <Play className="fill-current" />}
              {playing ? 'Stop' : 'Preview'}
            </Button>
            <Button onClick={begin} disabled={starting || sentenceCount === 0}>
              Start the cycle
              <ArrowRight />
              <Kbd className="border-primary-foreground/25 text-primary-foreground/80 bg-transparent">
                ↵
              </Kbd>
            </Button>
          </div>
        </div>
      </section>
    </div>
  )
}

// A stable empty list, so the waveform does not rebuild its regions on every render.
const NO_SENTENCES: never[] = []

function LengthOption({
  label,
  selected,
  onSelect,
}: {
  label: string
  selected: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        'h-10 rounded-xl border px-4 text-sm font-medium transition-colors duration-200',
        selected
          ? 'border-lake bg-lake-soft text-lake-foreground'
          : 'text-muted-foreground hover:bg-accent hover:text-foreground',
      )}
    >
      {label}
    </button>
  )
}
