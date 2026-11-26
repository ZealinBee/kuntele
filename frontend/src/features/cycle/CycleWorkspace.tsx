import { Pause, Scissors } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import type { ClipDetail } from '@/features/library/api'
import { usePlayer } from '@/features/player/PlayerContext'
import { sentenceIndexAt } from '@/features/player/timing'
import { useSettings } from '@/features/settings/api'
import { formatDuration } from '@/lib/format'
import { useShortcut } from '@/lib/shortcuts'

import {
  CYCLE_STEPS,
  useCompleteSession,
  useDiscardSession,
  useToggleFlag,
  useUpdateSession,
  type CycleSession,
  type CycleStep,
} from './api'
import { CycleStepper } from './CycleStepper'
import { sentencesInExcerpt } from './excerpt'
import { ListenPanel } from './ListenPanel'
import { CompleteView, DetailStep, DictateStep, FinalStep, GistStep, RevealStep } from './steps'
import { useActiveTime } from './useActiveTime'

const stepIndex = (step: CycleStep) => CYCLE_STEPS.findIndex((item) => item.id === step)

interface CycleWorkspaceProps {
  clip: ClipDetail
  session: CycleSession
  /** Called after the session has been thrown away, to return to the setup screen. */
  onDiscarded: () => void
}

/**
 * One pass through the listening cycle: the stepper, the player and the
 * current step. Must be rendered inside a <PlayerProvider>.
 */
export function CycleWorkspace({ clip: wholeClip, session, onDiscarded }: CycleWorkspaceProps) {
  const player = usePlayer()
  const discard = useDiscardSession(wholeClip.id)

  // When the session covers an excerpt, everything below works on a clip that
  // contains only the excerpt's sentences, and playback is confined to it.
  const { start_s: excerptStart, end_s: excerptEnd } = session
  const view = useMemo(
    () =>
      excerptStart !== null && excerptEnd !== null
        ? { start: excerptStart, end: excerptEnd }
        : undefined,
    [excerptStart, excerptEnd],
  )
  const clip = useMemo(
    () =>
      view
        ? {
            ...wholeClip,
            sentences: sentencesInExcerpt(wholeClip.sentences, {
              start_s: view.start,
              end_s: view.end,
            }),
          }
        : wholeClip,
    [wholeClip, view],
  )
  useEffect(() => {
    player.setBounds(view ?? null)
    return () => player.setBounds(null)
  }, [player, view])

  const navigate = useNavigate()
  const settings = useSettings()
  const update = useUpdateSession(clip.id, session.id)
  const complete = useCompleteSession(clip.id, session.id)
  const toggleFlag = useToggleFlag(clip.id, session.id)
  // The furthest step reached, so earlier steps can be revisited from the stepper.
  const [reached, setReached] = useState(session.step)
  // Set once the cycle is finished; then the summary is shown instead of a step.
  const [finished, setFinished] = useState<CycleSession | null>(null)
  const step = session.step
  const onError = (error: Error) => toast.error(error.message)

  const flaggedIds = useMemo(
    () => new Set(session.flagged_sentence_ids),
    [session.flagged_sentence_ids],
  )

  // Time spent here counts as intensive listening.
  useActiveTime((seconds) => update.mutate({ add_active_seconds: seconds }))

  // Start at the speed chosen in Settings.
  const defaultSpeed = settings.data?.playback_speed
  useEffect(() => {
    if (defaultSpeed) player.setRate(defaultSpeed)
  }, [defaultSpeed, player])

  const goTo = (next: CycleStep, extra: { gist?: string } = {}) => {
    player.pause()
    player.clearRange()
    // Each listening step starts from the beginning of the clip.
    player.seek(0)
    if (stepIndex(next) > stepIndex(reached)) setReached(next)
    update.mutate({ step: next, ...extra }, { onError })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const setFlag = (sentenceId: number, source: string) => {
    toggleFlag.mutate({ sentenceId, flagged: !flaggedIds.has(sentenceId), source }, { onError })
  }

  /** Flag (or unflag) the sentence at the playhead. */
  const flagCurrent = () => {
    const index = sentenceIndexAt(clip.sentences, player.getState().time)
    const sentence = clip.sentences[Math.max(index, 0)]
    if (sentence) setFlag(sentence.id, step === 'detail' ? 'detail_listen' : 'manual')
  }

  const pause = () => {
    player.pause()
    update.mutate(
      { status: 'paused' },
      { onSuccess: () => void navigate(`/library/${clip.id}`), onError },
    )
  }

  useShortcut('f', flagCurrent, {
    description: 'Flag the sentence as hard',
    group: 'Listening cycle',
    enabled: finished === null && (step === 'detail' || step === 'reveal'),
  })

  if (finished) {
    return <CompleteView clip={clip} session={finished} />
  }

  const listening = step !== 'dictate'

  return (
    <div className="grid grid-cols-1 gap-8">
      <header className="flex items-start justify-between gap-6">
        <div className="min-w-0">
          <p className="eyebrow mb-2">Kuuntelukierros</p>
          <h1 className="truncate text-3xl leading-tight">{clip.title}</h1>
          {view && (
            <p className="text-muted-foreground mt-1 text-sm tabular-nums">
              Excerpt {formatDuration(view.start)} – {formatDuration(view.end)} ·{' '}
              {clip.sentences.length} sentences
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            disabled={discard.isPending}
            onClick={() => {
              player.pause()
              // Back to the setup screen, to choose a different part of the clip.
              discard.mutate(session.id, { onSuccess: onDiscarded, onError })
            }}
          >
            <Scissors />
            Choose another part
          </Button>
          <Button variant="outline" size="sm" onClick={pause} disabled={update.isPending}>
            <Pause />
            Pause and leave
          </Button>
        </div>
      </header>

      <CycleStepper current={step} reached={reached} onSelect={goTo} />

      {listening && (
        <ListenPanel
          clip={clip}
          view={view}
          // Nothing is flagged yet during the first listen, and the last one is "clean".
          flaggedIds={step === 'detail' || step === 'reveal' ? flaggedIds : undefined}
        />
      )}

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={step}
          initial={{ opacity: 0, x: 16 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -16 }}
          transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
        >
          {step === 'gist' && (
            <GistStep gist={session.gist} onContinue={(gist) => goTo('detail', { gist })} />
          )}
          {step === 'detail' && (
            <DetailStep
              flaggedCount={flaggedIds.size}
              onFlagCurrent={flagCurrent}
              onContinue={() => goTo('reveal')}
            />
          )}
          {step === 'reveal' && (
            <RevealStep
              clip={clip}
              session={session}
              flaggedIds={flaggedIds}
              onToggleFlag={(sentenceId) => setFlag(sentenceId, 'manual')}
              onContinue={() => goTo('dictate')}
            />
          )}
          {step === 'dictate' && (
            <DictateStep clip={clip} session={session} onDone={() => goTo('final')} />
          )}
          {step === 'final' && (
            <FinalStep
              finishing={complete.isPending}
              onFinish={(rating) => {
                player.pause()
                complete.mutate(rating, { onSuccess: setFinished, onError })
              }}
            />
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  )
}
