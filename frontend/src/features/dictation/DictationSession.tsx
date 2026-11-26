import { ArrowRight, FilePenLine, Lightbulb, MessageCircleQuestion, RotateCcw, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { Kbd, ShortcutKeys } from '@/components/Kbd'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useFixSentenceText, type ClipDetail, type Sentence } from '@/features/library/api'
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

// While typing, plain keys go into the answer, so these use modifiers. The
// exceptions are the two used most: Tab replays the sentence and Shift+Tab
// goes back two seconds, while the cursor is in the answer box (Esc leaves
// the box, and Tab then moves the focus as usual).
//
// Option+arrows are deliberately left alone: in a text box they move the
// cursor by a word, which is needed when correcting an answer.
const TYPING_KEYS = {
  play: 'tab',
  back: 'shift+tab',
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

/** 1 -> "1 day", 12.4 -> "12 days", 45 -> "6 weeks", 200 -> "7 months" */
function formatInterval(days: number): string {
  const plural = (count: number, unit: string) => `${count} ${unit}${count === 1 ? '' : 's'}`
  if (days < 21) return plural(Math.max(Math.round(days), 1), 'day')
  if (days < 84) return plural(Math.round(days / 7), 'week')
  return plural(Math.round(days / 30), 'month')
}

/** One sentence to dictate, and the clip whose audio it is in. */
export interface DictationItem {
  sentence: Sentence
  clipId: number
  /** Shown above the sentence when the items come from several clips. */
  clipTitle?: string
}

/** Make dictation items out of some of a clip's sentences, keeping transcript order. */
export function itemsFromClip(clip: ClipDetail, sentenceIds?: number[]): DictationItem[] {
  const wanted = sentenceIds ? new Set(sentenceIds) : null
  return clip.sentences
    .filter((sentence) => wanted === null || wanted.has(sentence.id))
    .map((sentence) => ({ sentence, clipId: clip.id }))
}

interface DictationSessionProps {
  /**
   * The sentences to dictate, in order. Read once, when the session starts:
   * later changes to this prop are ignored, so the list cannot shift mid-session.
   */
  items: DictationItem[]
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
  items: initialItems,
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
  const updateSentence = useFixSentenceText()

  // My own copy of the items, so a transcript fix can be applied to it directly.
  const [items, setItems] = useState(initialItems)
  // The ids still to do, in order. Restarted with only the missed sentences.
  const [queue, setQueue] = useState(() => initialItems.map((item) => item.sentence.id))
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

  const queued = queue
    .map((id) => items.find((item) => item.sentence.id === id))
    .filter((item): item is DictationItem => item !== undefined)
  const sentences = queued.map((item) => item.sentence)
  const current = queued[index]
  const sentence = current?.sentence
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
    const item = items.find((candidate) => candidate.sentence.id === sentenceId)
    if (item) {
      // Consecutive sentences can come from different clips.
      player.load(`/api/clips/${item.clipId}/audio`)
      player.playRange(item.sentence.start_s, item.sentence.end_s)
    }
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
        onSuccess: (clip) => {
          // Put the corrected sentence into my copy of the list.
          const fixed = clip.sentences.find((candidate) => candidate.id === sentence.id)
          if (fixed) {
            setItems((previous) =>
              previous.map((item) =>
                item.sentence.id === fixed.id ? { ...item, sentence: fixed } : item,
              ),
            )
          }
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
    description: 'Play the sentence again (in the answer box)',
    // Only while the cursor is in the answer box; elsewhere Tab moves the focus.
    when: (event) => event.target === textarea.current,
  })
  useShortcut(TYPING_KEYS.back, backTwoSeconds, {
    ...whileTyping,
    description: 'Back 2 seconds (in the answer box)',
    when: (event) => event.target === textarea.current,
  })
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
  useShortcut('left', backTwoSeconds, { ...whileReading, description: 'Back 2 seconds' })
  useShortcut('l', toggleLoop, { ...whileReading, description: 'Repeat the sentence' })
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
          <p className="eyebrow mb-2 truncate">
            Sanelu · sentence {index + 1} of {sentences.length}
            {current.clipTitle && <span className="normal-case"> · {current.clipTitle}</span>}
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
              : { play: 'space', back: 'left', loop: 'l' }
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
              {result.review && (
                <p className="text-muted-foreground text-sm" aria-live="polite">
                  {result.review.rating === 'again'
                    ? 'Not there yet: this sentence comes back tomorrow.'
                    : `This sentence comes back in ${formatInterval(result.review.interval_days)}.`}
                </p>
              )}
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
                  // The answer is one line: Enter checks it, with or without Shift.
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    submit()
                  }
                  // Esc leaves the box, which gives Tab back its normal job.
                  if (event.key === 'Escape') event.currentTarget.blur()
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
                  // Keep the cursor in the answer box when this is clicked.
                  onMouseDown={(event) => event.preventDefault()}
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
