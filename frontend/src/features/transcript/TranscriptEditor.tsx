import { Merge, Minus, Play, Plus, Scissors, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'

import { ShortcutKeys } from '@/components/Kbd'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  useMergeSentence,
  useSplitSentence,
  useUpdateSentence,
  type ClipDetail,
  type Sentence,
} from '@/features/library/api'
import { usePlayer } from '@/features/player/PlayerContext'
import { nudge } from '@/features/player/timing'
import { formatDuration } from '@/lib/format'
import { useShortcut } from '@/lib/shortcuts'
import { cn } from '@/lib/utils'

/** How far one press moves a boundary, in seconds. */
const NUDGE_STEP = 0.05
/** After moving a boundary, this much audio next to it is played back. */
const AUDITION_SECONDS = 1.2

const GROUP = 'Transcript editor'

/** 62.35 -> "1:02.35" */
function formatPrecise(seconds: number): string {
  const whole = Math.floor(seconds)
  const hundredths = Math.round((seconds - whole) * 100)
  return `${formatDuration(whole)}.${String(Math.min(hundredths, 99)).padStart(2, '0')}`
}

function ToolButton({
  label,
  shortcut,
  onClick,
  disabled,
  children,
}: {
  label: string
  shortcut?: string
  onClick: () => void
  disabled?: boolean
  children: ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          aria-label={label}
          disabled={disabled}
          onClick={onClick}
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

/** Earlier / later buttons around a boundary's time. */
function BoundaryControl({
  name,
  time,
  shortcuts,
  onNudge,
}: {
  name: 'Start' | 'End'
  time: number
  shortcuts: [earlier: string, later: string]
  onNudge: (delta: number) => void
}) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-muted-foreground w-9 text-xs">{name}</span>
      <ToolButton
        label={`${name} 50 ms earlier`}
        shortcut={shortcuts[0]}
        onClick={() => onNudge(-NUDGE_STEP)}
      >
        <Minus />
      </ToolButton>
      <span className="w-16 text-center text-sm tabular-nums">{formatPrecise(time)}</span>
      <ToolButton
        label={`${name} 50 ms later`}
        shortcut={shortcuts[1]}
        onClick={() => onNudge(NUDGE_STEP)}
      >
        <Plus />
      </ToolButton>
    </div>
  )
}

/** The words of a sentence with a clickable gap between each pair. */
function SplitPicker({
  sentence,
  onPick,
  onCancel,
}: {
  sentence: Sentence
  onPick: (wordIndex: number) => void
  onCancel: () => void
}) {
  return (
    <div className="bg-muted rounded-xl p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-sm">Click the gap where the second sentence should begin.</p>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="Cancel split" onClick={onCancel}>
          <X />
        </Button>
      </div>
      <p className="transcript flex flex-wrap items-center gap-y-1" lang="fi">
        {sentence.words.map((word, index) => (
          <span key={index} className="flex items-center">
            {index > 0 && (
              <button
                type="button"
                aria-label={`Split before “${word.text}”`}
                onClick={() => onPick(index)}
                className="group mx-0.5 flex h-8 w-4 items-center justify-center rounded"
              >
                <span className="bg-birch group-hover:bg-lake h-5 w-0.5 rounded-full transition-all duration-150 group-hover:h-7 group-hover:w-1" />
              </button>
            )}
            <span>{word.text}</span>
          </span>
        ))}
      </p>
    </div>
  )
}

interface SelectedRowProps {
  clip: ClipDetail
  sentence: Sentence
  isLast: boolean
  /** Bumped by the parent to ask this row to focus its text box. */
  focusRequest: number
}

/** The sentence being edited: its text box and tools. */
function SelectedRow({ clip, sentence, isLast, focusRequest }: SelectedRowProps) {
  const player = usePlayer()
  const update = useUpdateSentence(clip.id)
  const merge = useMergeSentence(clip.id)
  const split = useSplitSentence(clip.id)
  const [draft, setDraft] = useState(sentence.text)
  const [splitting, setSplitting] = useState(false)
  // The boundaries as I last set them. Nudges build on this copy, not on the
  // server's, so pressing a key several times quickly moves several steps.
  const [bounds, setBounds] = useState({ start_s: sentence.start_s, end_s: sentence.end_s })
  const textarea = useRef<HTMLTextAreaElement>(null)
  const row = useRef<HTMLDivElement>(null)
  const duration = clip.duration_s ?? sentence.end_s
  const onError = (error: Error) => toast.error(error.message)

  // Focus the text box when asked to, but not merely because the row was
  // rebuilt after a save (when the request count is the same as before).
  const focusRequestAtMount = useRef(focusRequest)
  useEffect(() => {
    if (focusRequest !== focusRequestAtMount.current) textarea.current?.focus()
  }, [focusRequest])

  // Bring the row into view when it is selected.
  useEffect(() => {
    row.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [])

  // Dragging an edge on the waveform changes the boundaries from outside.
  const [seen, setSeen] = useState({ start_s: sentence.start_s, end_s: sentence.end_s })
  if (seen.start_s !== sentence.start_s || seen.end_s !== sentence.end_s) {
    setSeen({ start_s: sentence.start_s, end_s: sentence.end_s })
    if (!update.isPending) setBounds({ start_s: sentence.start_s, end_s: sentence.end_s })
  }

  const saveText = () => {
    const text = draft.trim().replace(/\s+/g, ' ')
    if (!text) return setDraft(sentence.text)
    if (text !== sentence.text) update.mutate({ sentenceId: sentence.id, text }, { onError })
  }

  /** Move one boundary, save, and play the audio next to it so I can hear the result. */
  const nudgeBoundary = (side: 'start' | 'end', delta: number) => {
    const moved = nudge(bounds, side, delta, duration)
    setBounds(moved)
    // Only the side that moved is sent, so two quick nudges cannot undo each other.
    const change = side === 'start' ? { start_s: moved.start_s } : { end_s: moved.end_s }
    update.mutate({ sentenceId: sentence.id, ...change }, { onError })
    if (side === 'start') {
      player.playRange(moved.start_s, Math.min(moved.start_s + AUDITION_SECONDS, moved.end_s), {
        exact: true,
      })
    } else {
      player.playRange(Math.max(moved.end_s - AUDITION_SECONDS, moved.start_s), moved.end_s, {
        exact: true,
      })
    }
  }

  const mergeWithNext = () => {
    if (!isLast) merge.mutate(sentence.id, { onError })
  }

  useShortcut('shift+left', () => nudgeBoundary('start', -NUDGE_STEP), {
    description: 'Start of sentence earlier',
    group: GROUP,
  })
  useShortcut('shift+right', () => nudgeBoundary('start', NUDGE_STEP), {
    description: 'Start of sentence later',
    group: GROUP,
  })
  useShortcut('alt+left', () => nudgeBoundary('end', -NUDGE_STEP), {
    description: 'End of sentence earlier',
    group: GROUP,
  })
  useShortcut('alt+right', () => nudgeBoundary('end', NUDGE_STEP), {
    description: 'End of sentence later',
    group: GROUP,
  })
  useShortcut('m', mergeWithNext, { description: 'Merge with the next sentence', group: GROUP })
  useShortcut('s', () => setSplitting((value) => !value), {
    description: 'Split the sentence',
    group: GROUP,
    enabled: sentence.words.length > 1,
  })

  return (
    <div ref={row} className="bg-card shadow-soft grid scroll-mt-80 scroll-mb-8 gap-4 rounded-2xl border p-4">
      <Textarea
        ref={textarea}
        lang="fi"
        aria-label="Sentence text"
        value={draft}
        rows={Math.max(1, Math.ceil(draft.length / 70))}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={saveText}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            event.currentTarget.blur()
          }
          if (event.key === 'Escape') {
            setDraft(sentence.text)
            const element = event.currentTarget
            requestAnimationFrame(() => element.blur())
          }
        }}
        className="transcript min-h-0 resize-none"
      />

      {splitting ? (
        <SplitPicker
          sentence={sentence}
          onCancel={() => setSplitting(false)}
          onPick={(wordIndex) => {
            setSplitting(false)
            split.mutate({ sentenceId: sentence.id, wordIndex }, { onError })
          }}
        />
      ) : (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <BoundaryControl
            name="Start"
            time={bounds.start_s}
            shortcuts={['shift+left', 'shift+right']}
            onNudge={(delta) => nudgeBoundary('start', delta)}
          />
          <BoundaryControl
            name="End"
            time={bounds.end_s}
            shortcuts={['alt+left', 'alt+right']}
            onNudge={(delta) => nudgeBoundary('end', delta)}
          />
          <div className="ml-auto flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => player.playRange(bounds.start_s, bounds.end_s, { exact: true })}
            >
              <Play />
              Play
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={sentence.words.length < 2}
              onClick={() => setSplitting(true)}
            >
              <Scissors />
              Split
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isLast || merge.isPending}
              onClick={mergeWithNext}
            >
              <Merge />
              Merge with next
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

interface TranscriptEditorProps {
  clip: ClipDetail
  /** The sentence being edited. Owned by the page so the waveform can show it too. */
  selectedId: number | null
  onSelect: (sentenceId: number) => void
}

/**
 * The transcript in edit mode. One sentence is selected at a time; it shows a
 * text box and tools to move its boundaries, split it, or merge it with the next.
 */
export function TranscriptEditor({ clip, selectedId, onSelect }: TranscriptEditorProps) {
  const player = usePlayer()
  const [focusRequest, setFocusRequest] = useState(0)
  const { sentences } = clip
  const selectedIndex = sentences.findIndex((sentence) => sentence.id === selectedId)

  const select = (sentence: Sentence) => {
    onSelect(sentence.id)
    player.playRange(sentence.start_s, sentence.end_s, { exact: true })
  }
  const selectByOffset = (offset: number) => {
    const next = sentences[Math.min(Math.max(selectedIndex + offset, 0), sentences.length - 1)]
    if (next && next.id !== selectedId) select(next)
  }

  useShortcut('up', () => selectByOffset(-1), { description: 'Previous sentence', group: GROUP })
  useShortcut('down', () => selectByOffset(1), { description: 'Next sentence', group: GROUP })
  useShortcut('enter', () => setFocusRequest((count) => count + 1), {
    description: 'Edit the text',
    group: GROUP,
  })
  useShortcut(
    'r',
    () => {
      const sentence = sentences[selectedIndex]
      if (sentence) player.playRange(sentence.start_s, sentence.end_s, { exact: true })
    },
    { description: 'Play the sentence', group: GROUP },
  )

  return (
    <ol className="grid gap-1">
      {sentences.map((sentence, index) =>
        sentence.id === selectedId ? (
          <li key={sentence.id} className="scroll-mt-80 py-1">
            <SelectedRow
              // A fresh row whenever the text changes on the server (after a merge, say).
              key={`${sentence.id}:${sentence.text}`}
              clip={clip}
              sentence={sentence}
              isLast={index === sentences.length - 1}
              focusRequest={focusRequest}
            />
          </li>
        ) : (
          <li key={sentence.id}>
            <button
              type="button"
              onClick={() => select(sentence)}
              className={cn(
                'hover:bg-accent/60 grid w-full grid-cols-[3.25rem_minmax(0,1fr)] items-baseline gap-3 rounded-xl px-3 py-1.5 text-left transition-colors duration-200',
              )}
            >
              <span className="text-muted-foreground text-xs tabular-nums">
                {formatDuration(sentence.start_s)}
              </span>
              <span className="transcript" lang="fi">
                {sentence.text}
              </span>
            </button>
          </li>
        ),
      )}
    </ol>
  )
}
