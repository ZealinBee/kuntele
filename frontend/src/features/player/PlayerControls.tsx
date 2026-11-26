import {
  Pause,
  Play,
  Repeat,
  Rewind,
  SkipBack,
  SkipForward,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import type { ReactNode } from 'react'

import { ShortcutKeys } from '@/components/Kbd'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { formatDuration } from '@/lib/format'
import { cn } from '@/lib/utils'

import { PLAYBACK_SPEEDS } from './engine'
import { usePlayer, usePlayerState } from './PlayerContext'

/** Zoom levels in pixels per second; 0 fits the whole clip in view. */
export const ZOOM_LEVELS = [0, 20, 40, 80, 160]

function ControlButton({
  label,
  shortcut,
  onClick,
  active,
  disabled,
  children,
}: {
  label: string
  shortcut?: string
  onClick: () => void
  active?: boolean
  disabled?: boolean
  children: ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={label}
          aria-pressed={active}
          disabled={disabled}
          onClick={onClick}
          className={cn(active && 'bg-lake-soft text-lake-foreground hover:bg-lake-soft')}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent className="flex items-center gap-2">
        {label}
        {shortcut && <ShortcutKeys keys={shortcut} />}
      </TooltipContent>
    </Tooltip>
  )
}

/** Current position and total length. Isolated because it re-renders every second. */
function TimeDisplay() {
  const seconds = usePlayerState((state) => Math.floor(state.time))
  const duration = usePlayerState((state) => state.duration)
  return (
    <span className="text-muted-foreground text-sm tabular-nums" aria-label="Position">
      <span className="text-foreground">{formatDuration(seconds)}</span> /{' '}
      {formatDuration(duration)}
    </span>
  )
}

interface PlayerControlsProps {
  onPreviousSentence: () => void
  onNextSentence: () => void
  /** Whether the current sentence repeats. */
  looping: boolean
  onToggleLoop: () => void
  zoom: number
  /** Leave out to hide the zoom buttons (when the waveform is fitted to an excerpt). */
  onZoomChange?: (zoom: number) => void
}

export function PlayerControls({
  onPreviousSentence,
  onNextSentence,
  looping,
  onToggleLoop,
  zoom,
  onZoomChange,
}: PlayerControlsProps) {
  const player = usePlayer()
  const playing = usePlayerState((state) => state.playing)
  const rate = usePlayerState((state) => state.rate)
  const ready = usePlayerState((state) => state.ready)
  const zoomIndex = ZOOM_LEVELS.indexOf(zoom)

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className="flex items-center gap-1">
        <ControlButton label="Previous sentence" shortcut="up" onClick={onPreviousSentence}>
          <SkipBack />
        </ControlButton>
        <ControlButton label="Back 2 seconds" shortcut="left" onClick={() => player.skip(-2)}>
          <Rewind />
        </ControlButton>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="icon-lg"
              aria-label={playing ? 'Pause' : 'Play'}
              disabled={!ready}
              onClick={() => player.toggle()}
              className="rounded-full"
            >
              {playing ? <Pause className="fill-current" /> : <Play className="fill-current" />}
            </Button>
          </TooltipTrigger>
          <TooltipContent className="flex items-center gap-2">
            {playing ? 'Pause' : 'Play'}
            <ShortcutKeys keys="space" />
          </TooltipContent>
        </Tooltip>
        <ControlButton label="Next sentence" shortcut="down" onClick={onNextSentence}>
          <SkipForward />
        </ControlButton>
        <ControlButton
          label={looping ? 'Stop repeating the sentence' : 'Repeat the sentence'}
          shortcut="l"
          active={looping}
          onClick={onToggleLoop}
        >
          <Repeat />
        </ControlButton>
      </div>

      <TimeDisplay />

      <div className="ml-auto flex items-center gap-4">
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

        {onZoomChange && (
          <div className="flex items-center">
            <ControlButton
              label="Zoom out"
              disabled={zoomIndex <= 0}
              onClick={() => onZoomChange(ZOOM_LEVELS[zoomIndex - 1])}
            >
              <ZoomOut />
            </ControlButton>
            <ControlButton
              label="Zoom in"
              disabled={zoomIndex >= ZOOM_LEVELS.length - 1}
              onClick={() => onZoomChange(ZOOM_LEVELS[zoomIndex + 1])}
            >
              <ZoomIn />
            </ControlButton>
          </div>
        )}
      </div>
    </div>
  )
}
