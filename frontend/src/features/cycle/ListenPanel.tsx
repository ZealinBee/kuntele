import { useState } from 'react'

import type { ClipDetail } from '@/features/library/api'
import { usePlayerState } from '@/features/player/PlayerContext'
import { PlayerControls, ZOOM_LEVELS } from '@/features/player/PlayerControls'
import { usePlayerControls } from '@/features/player/usePlayerControls'
import { Waveform } from '@/features/player/Waveform'

interface ListenPanelProps {
  clip: ClipDetail
  /** Sentences to tint as "hard" on the waveform. */
  flaggedIds?: ReadonlySet<number>
  /** The part of the clip this cycle covers; the waveform is fitted to it. */
  view?: { start: number; end: number }
}

/**
 * The waveform player as used inside the listening cycle: the same controls
 * and keys as on the clip page, without a transcript.
 */
export function ListenPanel({ clip, flaggedIds, view }: ListenPanelProps) {
  const controls = usePlayerControls(clip.sentences)
  const looping = usePlayerState((state) => state.range?.loop ?? false)
  const [zoom, setZoom] = useState(ZOOM_LEVELS[0])

  return (
    <section
      aria-label="Player"
      className="bg-card/95 shadow-soft sticky top-4 z-20 grid grid-cols-1 gap-4 rounded-2xl border p-5 backdrop-blur-md"
    >
      <Waveform
        clipId={clip.id}
        duration={clip.duration_s ?? 0}
        sentences={clip.sentences}
        flaggedIds={flaggedIds}
        pxPerSec={zoom}
        view={view}
      />
      <PlayerControls
        onPreviousSentence={controls.previousSentence}
        onNextSentence={controls.nextSentence}
        looping={looping}
        onToggleLoop={controls.toggleLoop}
        zoom={zoom}
        // An excerpt already fills the width, so there is nothing to zoom.
        onZoomChange={view ? undefined : setZoom}
      />
    </section>
  )
}
