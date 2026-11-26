import { ArrowRight, FilePenLine, Lightbulb, MessageCircleQuestion, RotateCcw, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { Kbd, ShortcutKeys } from '@/components/Kbd'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useUpdateSentence, type ClipDetail, type Sentence } from '@/features/library/api'
import { PLAYBACK_SPEEDS } from '@/features/player/engine'
import { usePlayer } from '@/features/player/PlayerContext'
import { useShortcut } from '@/lib/shortcuts'

import {
  useCheckDictation,
  useDiscardAttempt,
  useExplainAttempt,
  type Attempt,
  type AttemptContext,
} from './api'
import { DictationSummary } from './DictationSummary'
import { DiffView } from './DiffView'
import { ExplanationPanel } from './ExplanationPanel'
import { canGiveMoreHints, hintDisplay, hintWords, nextHint, NO_HINTS } from './hints'
import { SentenceAudio } from './SentenceAudio'

const GROUP = 'Dictation'

// While typing, plain keys go into the answer, so these use modifiers.
const TYPING_KEYS = {
  play: 'shift+enter',
  back: 'alt+left',
  loop: 'alt+l',
  slower: 'alt+,',
  faster: 'alt+.',
  hint: 'alt+h',
  previous: 'alt+up',
  next: 'alt+down',
}

/** Seconds elapsed since a `Date.now()` timestamp, to one decimal place. */
function secondsSince(timestamp: number): number {
  return Math.round((Date.now() - timestamp) / 100) / 10
}

interface DictationSessionProps {
  clip: ClipDetail
  /** The sentences to dictate, in order. */
  sentenceIds: number[]
  context: AttemptContext
  /** The listening-cycle session this belongs to, if any. */
  sessionId?: number
  onExit: () => void
  /** Label for the button that ends the session, on the summary screen. */
  doneLabel?: string
  /** Label for the button that leaves early. */
  exitLabel?: string
}

/**
 * Dictation of a list of sentences, one at a time: listen, type what you
 * hear, check, read the result, move on. Must be inside a <PlayerProvider>.
 */
export function DictationSession({
  clip,
  sentenceIds,
  context,
  sessionId,
  onExit,
  doneLabel = 'Back to the clip',
  exitLabel = 'Exit',
}: DictationSessionProps) {
  const player = usePlayer()
  const check = useCheckDictation()
  const discard = useDiscardAttempt()
  const explain = useExplainAttempt()
  const updateSentence = useUpdateSentence(clip.id)

  // The list can be restarted with only the missed sentences.
  const [queue, setQueue] = useState(sentenceIds)
  const [index, setIndex] = useState(0)
  const [attempts, setAttempts] = useState(() => new Map<number, Attempt>())
  const [finished, setFinished] = useState(false)

  // Per-sentence state, reset by `startSentence`.
  const [answer, setAnswer] = useState('')
  const [hints, setHints] = useState(NO_HINTS)
  const [result, setResult] = useState<Attempt | null>(null)
  const [looping, setLooping] = useState(false)
  const [fixing, setFixing] = useState<string | null>(null)
  const plays = useRef(0)
  const startedAt = useRef(0)
  const textarea = useRef<HTMLTextAreaElement>(null)

  // Look sentences up by id each render, so transcript fixes show at once.
  const sentences = queue
    .map((id) => clip.sentences.find((sentence) => sentence.id === id))
    .filter((sentence): sentence is Sentence => sentence !== undefined)
  const sentence = sentences[index]
  const typing = result === null && fixing === null && !finished
  const words = sentence ? hintWords(sentence.text) : []

  const playSentence = (loop = looping) => {
    if (!sentence) return
    plays.current += 1
    player.playRange(sentence.start_s, sentence.end_s, { loop })
  }

  const startSentence = (nextIndex: number) => {
    setIndex(nextIndex)
    setAnswer('')
    setHints(NO_HINTS)
    setResult(null)
    setFixing(null)
    setLooping(false)
    explain.reset()
    plays.current = 0
  }

  // Play each new sentence as it comes up, and put the cursor in the answer box.
  const sentenceId = sentence?.id
  useEffect(() => {
    if (sentenceId === undefined || finished) return
    startedAt.current = Date.now()
    plays.current = 1
    const current = clip.sentences.find((item) => item.id === sentenceId)
    if (current) player.playRange(current.start_s, current.end_s)
    textarea.current?.focus()
    return () => player.pause()
    // Only when the sentence changes: not when its text is edited.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sentenceId, finished, player])

  const backTwoSeconds = () => {
    if (!sentence) return
    const state = player.getState()
    // After the sentence has finished, "back" replays its last two seconds.
    const from = state.range ? state.time : sentence.end_s
    player.playRange(Math.max(from - 2, sentence.start_s), sentence.end_s, { loop: looping })
  }

  const toggleLoop = () => {
    const next = !looping
    setLooping(next)
    if (next) playSentence(true)
    else player.setLoop(false)
  }

  const changeSpeed = (step: number) => {
    const current = PLAYBACK_SPEEDS.indexOf(
      player.getState().rate as (typeof PLAYBACK_SPEEDS)[number],
    )
    const next = PLAYBACK_SPEEDS[Math.min(Math.max(current + step, 0), PLAYBACK_SPEEDS.length - 1)]
    if (next) player.setRate(next)
  }

  const submit = () => {
    if (!sentence || check.isPending || answer.trim() === '') return
    player.pause()
    check.mutate(
      {
        sentence_id: sentence.id,
        answer,
        context,
        session_id: sessionId,
        hints: {
          word_count: hints.level >= 1,
          first_letters: hints.level >= 2,
          revealed_words: hints.revealedWords,
        },
        // The first play is not a replay.
        replay_count: Math.max(plays.current - 1, 0),
        playback_speed: player.getState().rate,
        duration_s: secondsSince(startedAt.current),
      },
      {
        onSuccess: (attempt) => {
          setResult(attempt)
          setAttempts((previous) => new Map(previous).set(sentence.id, attempt))
        },
        onError: (error) => toast.error(error.message),
      },
    )
  }

  const goTo = (nextIndex: number) => {
    if (nextIndex >= sentences.length) {
      player.pause()
      setFinished(true)
    } else if (nextIndex >= 0) {
      startSentence(nextIndex)
    }
  }

  const retry = () => {
    setAnswer('')
    setResult(null)
    explain.reset()
    playSentence()
  }

  /** "Why?": ask Claude to explain the mistakes. Asked once per result. */
  const hasErrors = result !== null && result.words.some((word) => word.kind === 'error')
  const askWhy = () => {
    if (result && hasErrors && explain.isIdle) explain.mutate(result.id)
  }

  /** "The transcript is wrong": this attempt should not count; let me fix the text. */
  const startFixing = () => {
    if (!sentence || !result) return
    discard.mutate(result.id, { onError: (error) => toast.error(error.message) })
    setAttempts((previous) => {
      const next = new Map(previous)
      next.delete(sentence.id)
      return next
    })
    setFixing(sentence.text)
  }

  const saveFix = () => {
    if (!sentence || fixing === null) return
    const text = fixing.trim().replace(/\s+/g, ' ')
    const done = () => {
      setFixing(null)
      retry()
    }
    if (!text || text === sentence.text) return done()
    updateSentence.mutate(
      { sentenceId: sentence.id, text },
      {
        onSuccess: () => {
          toast.success('Transcript corrected. That attempt was not counted.')
          done()
        },
        onError: (error) => toast.error(error.message),
      },
    )
  }

  // --- Shortcuts while typing (they work inside the answer box) -------------
  const whileTyping = { group: GROUP, enabled: typing, allowInInput: true }
  useShortcut(TYPING_KEYS.play, () => playSentence(), {
    ...whileTyping,
    description: 'Play the sentence',
  })
  useShortcut(TYPING_KEYS.back, backTwoSeconds, { ...whileTyping, description: 'Back 2 seconds' })
  useShortcut(TYPING_KEYS.loop, toggleLoop, { ...whileTyping, description: 'Repeat the sentence' })
  useShortcut(TYPING_KEYS.slower, () => changeSpeed(-1), { ...whileTyping, description: 'Slower' })
  useShortcut(TYPING_KEYS.faster, () => changeSpeed(1), { ...whileTyping, description: 'Faster' })
  useShortcut(TYPING_KEYS.hint, () => setHints((state) => nextHint(state, words.length)), {
    ...whileTyping,
    description: 'Next hint',
  })
  useShortcut(TYPING_KEYS.previous, () => goTo(index - 1), {
    ...whileTyping,
    description: 'Previous sentence',
  })
  useShortcut(TYPING_KEYS.next, () => goTo(index + 1), {
    ...whileTyping,
    description: 'Skip to the next sentence',
  })

  // --- Shortcuts while reading the result (no text box, so plain keys) ------
  const whileReading = { group: GROUP, enabled: result !== null && fixing === null && !finished }
  useShortcut('enter', () => goTo(index + 1), { ...whileReading, description: 'Next sentence' })
  useShortcut('space', () => playSentence(), { ...whileReading, description: 'Hear it again' })
  useShortcut('r', retry, { ...whileReading, description: 'Try the sentence again' })
  useShortcut('w', startFixing, { ...whileReading, description: 'The transcript is wrong' })
  useShortcut('y', askWhy, {
    ...whileReading,
    enabled: whileReading.enabled && hasErrors,
    description: 'Why? Explain my mistakes',
  })

  if (finished || !sentence) {
    return (
      <DictationSummary
        sentences={sentences}
        attempts={attempts}
        doneLabel={doneLabel}
        onDone={onExit}
        onPracticeMissed={(ids) => {
          setQueue(ids)
          setAttempts(new Map())
          setFinished(false)
          startSentence(0)
        }}
      />
    )
  }

  const shown = hintDisplay(sentence.text, hints)

  return (
    <div className="grid gap-6">
      <header className="flex items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <p className="eyebrow mb-2">
            Sanelu · sentence {index + 1} of {sentences.length}
          </p>
          <div
            role="progressbar"
            aria-label="Progress through the sentences"
            aria-valuemin={0}
            aria-valuemax={sentences.length}
            aria-valuenow={index}
            className="bg-muted h-1 overflow-hidden rounded-full"
          >
            <div
              className="bg-primary h-full rounded-full transition-[width] duration-500 ease-out"
              style={{ width: `${(index / sentences.length) * 100}%` }}
            />
          </div>
        </div>
        <Button variant="ghost" size="sm" onClick={onExit}>
          <X />
          {exitLabel}
        </Button>
      </header>

      <section className="bg-card shadow-soft grid gap-5 rounded-2xl border p-6">
        <SentenceAudio
          sentence={sentence}
          looping={looping}
          onPlay={() => playSentence()}
          onBack={backTwoSeconds}
          onToggleLoop={toggleLoop}
          shortcuts={
            typing
              ? { play: TYPING_KEYS.play, back: TYPING_KEYS.back, loop: TYPING_KEYS.loop }
              : { play: 'space', back: TYPING_KEYS.back, loop: TYPING_KEYS.loop }
          }
        />

        <AnimatePresence mode="wait" initial={false}>
          {fixing !== null ? (
            <motion.div
              key="fixing"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="grid gap-3"
            >
              <p className="text-sm">
                Correct the transcript so it matches what is said. The attempt you just made is not
                counted.
              </p>
              <Textarea
                autoFocus
                lang="fi"
                aria-label="Transcript of this sentence"
                value={fixing}
                rows={2}
                onChange={(event) => setFixing(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault()
                    saveFix()
                  }
                }}
                className="transcript resize-none"
              />
              <div className="flex gap-2">
                <Button onClick={saveFix} disabled={updateSentence.isPending}>
                  Save and try again
                </Button>
                <Button variant="ghost" onClick={() => playSentence()}>
                  Play the sentence
                </Button>
              </div>
            </motion.div>
          ) : result !== null ? (
            <motion.div
              key="result"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="grid gap-6"
            >
              <DiffView attempt={result} />
              {!explain.isIdle && (
                <ExplanationPanel explanation={explain.data} error={explain.error} />
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Button onClick={() => goTo(index + 1)}>
                  {index + 1 < sentences.length ? 'Next sentence' : 'Finish'}
                  <ArrowRight />
                  <Kbd className="border-primary-foreground/25 text-primary-foreground/80 bg-transparent">
                    ↵
                  </Kbd>
                </Button>
                <Button variant="outline" onClick={retry}>
                  <RotateCcw />
                  Try again
                  <Kbd>R</Kbd>
                </Button>
                {hasErrors && explain.isIdle && (
                  <Button variant="outline" onClick={askWhy}>
                    <MessageCircleQuestion />
                    Why?
                    <Kbd>Y</Kbd>
                  </Button>
                )}
                <Button variant="ghost" className="ml-auto" onClick={startFixing}>
                  <FilePenLine />
                  The transcript is wrong
                  <Kbd>W</Kbd>
                </Button>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="typing"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="grid gap-4"
            >
              {hints.level >= 1 && (
                <div className="bg-muted rounded-xl px-4 py-3" aria-live="polite">
                  <p className="text-muted-foreground text-xs">
                    Hint: {words.length} {words.length === 1 ? 'word' : 'words'}
                  </p>
                  {shown && (
                    <p className="transcript mt-1 font-mono text-base tracking-wide" lang="fi">
                      {shown.join(' ')}
                    </p>
                  )}
                </div>
              )}

              <Textarea
                ref={textarea}
                // Focused whenever it appears: on a new sentence, a retry, or after a fix.
                // (The box is mounted late, after the previous view has faded out.)
                autoFocus
                lang="fi"
                aria-label="Write what you hear"
                placeholder="Kirjoita, mitä kuulet…"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                value={answer}
                rows={3}
                onChange={(event) => setAnswer(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault()
                    submit()
                  }
                }}
                className="transcript resize-none"
              />

              <div className="flex flex-wrap items-center gap-2">
                <Button onClick={submit} disabled={check.isPending || answer.trim() === ''}>
                  Check
                  <Kbd className="border-primary-foreground/25 text-primary-foreground/80 bg-transparent">
                    ↵
                  </Kbd>
                </Button>
                <Button
                  variant="outline"
                  disabled={!canGiveMoreHints(hints, words.length)}
                  onClick={() => setHints((state) => nextHint(state, words.length))}
                >
                  <Lightbulb />
                  {hints.level === 0
                    ? 'Hint: word count'
                    : hints.level === 1
                      ? 'Hint: first letters'
                      : 'Hint: reveal a word'}
                </Button>
                <p className="text-muted-foreground ml-auto flex items-center gap-2 text-xs">
                  <ShortcutKeys keys={TYPING_KEYS.play} /> replay
                  <ShortcutKeys keys={TYPING_KEYS.back} className="ml-2" /> back 2 s
                  <ShortcutKeys keys={TYPING_KEYS.hint} className="ml-2" /> hint
                </p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </section>
    </div>
  )
}
