import { Pause, Play, Repeat, Rewind } from 'lucide-react'

import { ShortcutKeys } from '@/components/Kbd'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { Sentence } from '@/features/library/api'
import { PLAYBACK_SPEEDS } from '@/features/player/engine'
import { usePlayer, usePlayerState } from '@/features/player/PlayerContext'
import { cn } from '@/lib/utils'

interface SentenceAudioProps {
  sentence: Sentence
  looping: boolean
  onPlay: () => void
  onBack: () => void
  onToggleLoop: () => void
  /** The key combinations to show in tooltips; they differ while typing. */
  shortcuts: { play: string; back: string; loop: string }
}

/**
 * Audio controls for one sentence: play, back 2 seconds, repeat and speed,
 * with a bar showing how far through the sentence playback is. There is
 * deliberately no waveform here: its shape would give away the word count.
 */
export function SentenceAudio({
  sentence,
  looping,
  onPlay,
  onBack,
  onToggleLoop,
  shortcuts,
}: SentenceAudioProps) {
  const player = usePlayer()
  const playing = usePlayerState((state) => state.playing)
  const rate = usePlayerState((state) => state.rate)
  // Progress through the sentence in whole percent, so it re-renders at most 100 times.
  const percent = usePlayerState((state) => {
    const length = sentence.end_s - sentence.start_s
    if (length <= 0) return 0
    const fraction = (state.time - sentence.start_s) / length
    return Math.round(Math.min(Math.max(fraction, 0), 1) * 100)
  })

  return (
    <div
      className="flex flex-wrap items-center gap-x-4 gap-y-3"
      // Clicking play, back, repeat or a speed must not take the cursor out of
      // the answer box: stopping the mouse-down keeps the focus where it is.
      onMouseDown={(event) => event.preventDefault()}
    >
      <div className="flex items-center gap-1">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="icon-lg"
              className="rounded-full"
              aria-label={playing ? 'Pause' : 'Play the sentence'}
              onClick={() => (playing ? player.pause() : onPlay())}
            >
              {playing ? <Pause className="fill-current" /> : <Play className="fill-current" />}
            </Button>
          </TooltipTrigger>
          <TooltipContent className="flex items-center gap-2">
            Play the sentence
            <ShortcutKeys keys={shortcuts.play} />
          </TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Back 2 seconds" onClick={onBack}>
              <Rewind />
            </Button>
          </TooltipTrigger>
          <TooltipContent className="flex items-center gap-2">
            Back 2 seconds
            <ShortcutKeys keys={shortcuts.back} />
          </TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Repeat the sentence"
              aria-pressed={looping}
              onClick={onToggleLoop}
              className={cn(looping && 'bg-lake-soft text-lake-foreground hover:bg-lake-soft')}
            >
              <Repeat />
            </Button>
          </TooltipTrigger>
          <TooltipContent className="flex items-center gap-2">
            Repeat the sentence
            <ShortcutKeys keys={shortcuts.loop} />
          </TooltipContent>
        </Tooltip>
      </div>

      <div
        role="progressbar"
        aria-label="Position in the sentence"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="bg-muted h-1.5 min-w-32 flex-1 overflow-hidden rounded-full"
      >
        <div className="bg-lake h-full rounded-full" style={{ width: `${percent}%` }} />
      </div>

      <div role="radiogroup" aria-label="Playback speed" className="flex items-center gap-0.5">
        {PLAYBACK_SPEEDS.map((speed) => (
          <button
            key={speed}
            type="button"
            role="radio"
            aria-checked={rate === speed}
            onClick={() => player.setRate(speed)}
            className={cn(
              'text-muted-foreground h-7 rounded-md px-2 text-xs font-medium tabular-nums transition-colors duration-200',
              rate === speed
                ? 'bg-lake-soft text-lake-foreground'
                : 'hover:bg-accent hover:text-foreground',
            )}
          >
            {speed === 1 ? '1×' : `${speed}×`}
          </button>
        ))}
      </div>
    </div>
  )
}
