import { Check, Keyboard, Pencil } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'

import { Kbd } from '@/components/Kbd'
import { Button } from '@/components/ui/button'
import { useUpdateSentence, type ClipDetail } from '@/features/library/api'
import { useSettings } from '@/features/settings/api'
import { TranscriptEditor } from '@/features/transcript/TranscriptEditor'
import { TranscriptView } from '@/features/transcript/TranscriptView'
import { useShortcut } from '@/lib/shortcuts'

import { PLAYBACK_SPEEDS } from './engine'
import { usePlayer, usePlayerState } from './PlayerContext'
import { PlayerControls, ZOOM_LEVELS } from './PlayerControls'
import { sentenceIndexAt } from './timing'
import { Waveform } from './Waveform'

const GROUP = 'Player'

/** Going "back" within the first second of a sentence goes to the previous one instead. */
const RESTART_THRESHOLD = 1

/**
 * The working area of a clip: the waveform player on top (it stays in view
 * while scrolling) and the transcript below, either for reading along or for
 * editing. Must be rendered inside a <PlayerProvider>.
 */
export function ClipWorkspace({ clip }: { clip: ClipDetail }) {
  const player = usePlayer()
  const navigate = useNavigate()
  const settings = useSettings()
  const updateSentence = useUpdateSentence(clip.id)
  const looping = usePlayerState((state) => state.range?.loop ?? false)
  const [editing, setEditing] = useState(false)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [zoom, setZoom] = useState(ZOOM_LEVELS[0])
  const { sentences } = clip
  const duration = clip.duration_s ?? 0

  // Start at the speed chosen in Settings.
  const defaultSpeed = settings.data?.playback_speed
  useEffect(() => {
    if (defaultSpeed) player.setRate(defaultSpeed)
  }, [defaultSpeed, player])

  const currentIndex = () => sentenceIndexAt(sentences, player.getState().time)

  /** Move to another sentence, keeping "repeat" on if it was on. */
  const goToSentence = (index: number) => {
    const sentence = sentences[Math.min(Math.max(index, 0), sentences.length - 1)]
    if (!sentence) return
    if (player.getState().range?.loop) {
      player.playRange(sentence.start_s, sentence.end_s, { loop: true })
    } else {
      player.clearRange()
      player.seek(sentence.start_s)
    }
  }

  const previousSentence = () => {
    const index = currentIndex()
    const current = sentences[index]
    const intoSentence = current ? player.getState().time - current.start_s : 0
    goToSentence(intoSentence > RESTART_THRESHOLD ? index : index - 1)
  }
  const nextSentence = () => goToSentence(currentIndex() + 1)

  const replaySentence = () => {
    const sentence = sentences[Math.max(currentIndex(), 0)]
    if (sentence) player.playRange(sentence.start_s, sentence.end_s)
  }

  const toggleLoop = () => {
    if (player.getState().range?.loop) return player.clearRange()
    const sentence = sentences[Math.max(currentIndex(), 0)]
    if (sentence) player.playRange(sentence.start_s, sentence.end_s, { loop: true })
  }

  const changeSpeed = (step: number) => {
    const index = PLAYBACK_SPEEDS.indexOf(player.getState().rate as (typeof PLAYBACK_SPEEDS)[number])
    const next = PLAYBACK_SPEEDS[Math.min(Math.max(index + step, 0), PLAYBACK_SPEEDS.length - 1)]
    if (next) player.setRate(next)
  }

  const toggleEditing = () => {
    if (!editing) {
      player.pause()
      // Start on the sentence the playhead is in.
      setSelectedId(sentences[Math.max(currentIndex(), 0)]?.id ?? null)
    }
    setEditing(!editing)
  }

  useShortcut('space', () => player.toggle(), { description: 'Play or pause', group: GROUP })
  useShortcut('left', () => player.skip(-2), { description: 'Back 2 seconds', group: GROUP })
  useShortcut('right', () => player.skip(2), { description: 'Forward 2 seconds', group: GROUP })
  // Comma and full stop are plain keys on both Finnish and US keyboards.
  useShortcut(',', () => changeSpeed(-1), { description: 'Slower', group: GROUP })
  useShortcut('.', () => changeSpeed(1), { description: 'Faster', group: GROUP })
  useShortcut('e', toggleEditing, {
    description: editing ? 'Finish editing the transcript' : 'Edit the transcript',
    group: GROUP,
  })
  // While editing, the arrow keys and "r" belong to the editor's selected sentence.
  useShortcut('up', previousSentence, {
    description: 'Previous sentence',
    group: GROUP,
    enabled: !editing,
  })
  useShortcut('down', nextSentence, { description: 'Next sentence', group: GROUP, enabled: !editing })
  useShortcut('r', replaySentence, {
    description: 'Replay the sentence',
    group: GROUP,
    enabled: !editing,
  })
  useShortcut('l', toggleLoop, { description: 'Repeat the sentence', group: GROUP })
  useShortcut('d', () => void navigate(`/library/${clip.id}/dictate`), {
    description: 'Dictate this clip',
    group: GROUP,
    enabled: !editing,
  })

  return (
    <div>
      <section
        aria-label="Player"
        className="bg-card/95 shadow-soft sticky top-4 z-20 mb-8 grid gap-4 rounded-2xl border p-5 backdrop-blur-md"
      >
        <Waveform
          clipId={clip.id}
          duration={duration}
          sentences={sentences}
          editable={editing}
          pxPerSec={zoom}
          onBoundaryChange={(sentenceId, start_s, end_s) => {
            setSelectedId(sentenceId)
            updateSentence.mutate(
              { sentenceId, start_s, end_s },
              { onError: (error) => toast.error(error.message) },
            )
          }}
        />
        <PlayerControls
          onPreviousSentence={previousSentence}
          onNextSentence={nextSentence}
          looping={looping}
          onToggleLoop={toggleLoop}
          zoom={zoom}
          onZoomChange={setZoom}
        />
      </section>

      <div className="mb-4 flex items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl">Transcript</h2>
          {editing && (
            <p className="text-muted-foreground mt-1 text-sm">
              Select a sentence to fix its text or timing. You can also drag sentence edges on the
              waveform.
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          {!editing && (
            <Button asChild variant="outline" size="sm">
              <Link to={`/library/${clip.id}/dictate`}>
                <Keyboard />
                Dictate
                <Kbd>D</Kbd>
              </Link>
            </Button>
          )}
          <Button variant={editing ? 'default' : 'outline'} size="sm" onClick={toggleEditing}>
          {editing ? <Check /> : <Pencil />}
          {editing ? 'Done' : 'Edit transcript'}
          <Kbd className={editing ? 'border-primary-foreground/25 text-primary-foreground/80 bg-transparent' : undefined}>
            E
          </Kbd>
          </Button>
        </div>
      </div>

      {editing ? (
        <TranscriptEditor clip={clip} selectedId={selectedId} onSelect={setSelectedId} />
      ) : (
        <TranscriptView sentences={sentences} />
      )}
    </div>
  )
}
