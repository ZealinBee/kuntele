import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import WaveSurfer from 'wavesurfer.js'
import RegionsPlugin, { type Region } from 'wavesurfer.js/dist/plugins/regions.esm.js'

import { Skeleton } from '@/components/ui/skeleton'
import type { Sentence } from '@/features/library/api'
import { apiGet } from '@/lib/api'
import { useTheme } from '@/lib/theme'
import { cn } from '@/lib/utils'

import { usePlayer, usePlayerState } from './PlayerContext'
import { sentenceIndexAt } from './timing'

const HEIGHT = 112

/** Region backgrounds. They are DOM elements, so CSS variables work directly. */
const REGION_COLORS = {
  idle: 'transparent',
  active: 'color-mix(in srgb, var(--lake) 20%, transparent)',
  flagged: 'color-mix(in srgb, var(--warning) 20%, transparent)',
  activeFlagged: 'color-mix(in srgb, var(--warning) 34%, transparent)',
}

/** The waveform itself is painted on a canvas, which needs real colour values. */
function readCanvasColors() {
  const style = getComputedStyle(document.documentElement)
  return {
    waveColor: style.getPropertyValue('--birch').trim(),
    progressColor: style.getPropertyValue('--lake').trim(),
  }
}

const regionId = (sentenceId: number) => `s-${sentenceId}`

interface WaveformProps {
  clipId: number
  /** Length of the audio in seconds. */
  duration: number
  sentences: Sentence[]
  /** Sentences to tint as "hard". */
  flaggedIds?: ReadonlySet<number>
  /** Let the edges of sentences be dragged. */
  editable?: boolean
  /** Called when a sentence edge has been dragged to a new place. */
  onBoundaryChange?: (sentenceId: number, start: number, end: number) => void
  /** Zoom: horizontal pixels per second of audio. 0 fits the whole clip. */
  pxPerSec?: number
  className?: string
}

/**
 * The clip's waveform, with one region per sentence. Click anywhere to seek.
 * The outline comes precomputed from the server, so it appears at once.
 */
export function Waveform({
  clipId,
  duration,
  sentences,
  flaggedIds,
  editable = false,
  onBoundaryChange,
  pxPerSec = 0,
  className,
}: WaveformProps) {
  const player = usePlayer()
  const { resolvedTheme } = useTheme()
  const container = useRef<HTMLDivElement>(null)
  const wavesurfer = useRef<WaveSurfer | null>(null)
  const regions = useRef<ReturnType<typeof RegionsPlugin.create> | null>(null)
  const regionById = useRef(new Map<number, Region>())
  // True once wavesurfer has drawn; zooming or adding regions earlier throws.
  const [ready, setReady] = useState(false)
  // Kept in a ref so the regions do not need rebuilding when the callback changes.
  const onBoundaryChangeRef = useRef(onBoundaryChange)
  useEffect(() => {
    onBoundaryChangeRef.current = onBoundaryChange
  })

  const peaks = useQuery({
    queryKey: ['clips', 'peaks', clipId],
    queryFn: () => apiGet<number[]>(`/clips/${clipId}/peaks`),
    staleTime: Infinity,
  })

  const activeIndex = usePlayerState((state) => sentenceIndexAt(sentences, state.time))
  const activeId = sentences[activeIndex]?.id ?? null

  // Create the waveform once the outline has loaded.
  useEffect(() => {
    if (!container.current || !peaks.data || !player.audio) return
    const regionsPlugin = RegionsPlugin.create()
    const instance = WaveSurfer.create({
      container: container.current,
      media: player.audio,
      peaks: [peaks.data],
      duration,
      height: HEIGHT,
      barWidth: 2,
      barGap: 1.5,
      barRadius: 2,
      normalize: true,
      cursorWidth: 2,
      cursorColor: 'var(--foreground)',
      dragToSeek: true,
      autoScroll: true,
      autoCenter: true,
      hideScrollbar: true,
      plugins: [regionsPlugin],
      ...readCanvasColors(),
    })
    instance.on('ready', () => setReady(true))
    regionsPlugin.on('region-updated', (region) => {
      const sentenceId = Number(region.id.slice(2))
      onBoundaryChangeRef.current?.(sentenceId, region.start, region.end)
    })
    wavesurfer.current = instance
    regions.current = regionsPlugin
    const byId = regionById.current
    return () => {
      instance.destroy()
      wavesurfer.current = null
      regions.current = null
      byId.clear()
      setReady(false)
    }
  }, [peaks.data, duration, player])

  // Repaint in the new colours when the theme changes.
  useEffect(() => {
    if (ready) wavesurfer.current?.setOptions(readCanvasColors())
  }, [resolvedTheme, ready])

  useEffect(() => {
    if (ready) wavesurfer.current?.zoom(pxPerSec)
  }, [pxPerSec, ready])

  // One region per sentence. Rebuilt when the sentences or edit mode change.
  useEffect(() => {
    const plugin = regions.current
    if (!plugin || !ready) return
    plugin.clearRegions()
    regionById.current.clear()
    for (const sentence of sentences) {
      const region = plugin.addRegion({
        id: regionId(sentence.id),
        start: sentence.start_s,
        end: sentence.end_s,
        color: REGION_COLORS.idle,
        drag: false,
        resize: editable,
        minLength: 0.1,
      })
      regionById.current.set(sentence.id, region)
    }
  }, [sentences, editable, ready])

  // Tint the sentence being played and the ones flagged as hard.
  useEffect(() => {
    for (const [sentenceId, region] of regionById.current) {
      const active = sentenceId === activeId
      const flagged = flaggedIds?.has(sentenceId) ?? false
      const color =
        active && flagged
          ? REGION_COLORS.activeFlagged
          : active
            ? REGION_COLORS.active
            : flagged
              ? REGION_COLORS.flagged
              : REGION_COLORS.idle
      if (region.color !== color) region.setOptions({ color })
    }
  }, [activeId, flaggedIds, sentences, editable, ready])

  return (
    <div className={cn('relative', className)} style={{ height: HEIGHT }}>
      {(peaks.isPending || (peaks.isSuccess && !ready)) && <Skeleton className="absolute inset-0 rounded-lg" />}
      {peaks.isError && (
        <p className="text-muted-foreground absolute inset-0 flex items-center justify-center text-sm">
          The waveform could not be loaded. Playback still works.
        </p>
      )}
      <div
        ref={container}
        className="waveform"
        data-editable={editable}
        role="img"
        aria-label="Waveform of the clip. Click to move the playhead."
      />
    </div>
  )
}
