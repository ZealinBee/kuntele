import { motion } from 'motion/react'
import type { ReactNode } from 'react'

import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { WordPopover } from '@/features/vocabulary/WordPopover'
import { cn } from '@/lib/utils'

import type { Attempt, ErrorCategory, Segment, WordResult } from './api'
import { CATEGORIES, CATEGORY_ORDER, EQUIVALENCE_NOTES } from './categories'

/** A word cut into pieces, with the differing pieces marked. */
function MarkedWord({ segments, fallback }: { segments: Segment[]; fallback: string }) {
  if (segments.length === 0) return <span className="err-mark">{fallback}</span>
  return (
    <>
      {segments.map(([text, same], index) =>
        same ? <span key={index}>{text}</span> : <span key={index} className="err-mark">{text}</span>,
      )}
    </>
  )
}

/**
 * The transcript's word in the result. Clicking it opens the same popover as
 * in a transcript: dictionary form, gloss, and "save to vocabulary". An extra
 * word has no place in the transcript, so there is nothing to look up.
 */
function TranscriptWord({
  word,
  sentenceId,
  className,
  children,
}: {
  word: WordResult
  sentenceId: number | null
  className?: string
  children: ReactNode
}) {
  if (sentenceId === null || word.reference_index === null || word.expected === null) {
    return <span className={className}>{children}</span>
  }
  return (
    <WordPopover
      sentenceId={sentenceId}
      wordIndex={word.reference_index}
      className={cn(
        className,
        'hover:bg-lake-soft/70 data-[state=open]:bg-lake-soft cursor-pointer rounded-[3px]',
      )}
    >
      {children}
    </WordPopover>
  )
}

/**
 * One aligned position: the transcript's word on top and, where it differs,
 * what I wrote underneath.
 */
function WordColumn({ word, sentenceId }: { word: WordResult; sentenceId: number | null }) {
  if (word.kind === 'correct') {
    return (
      <span className="inline-flex flex-col items-center">
        <TranscriptWord word={word} sentenceId={sentenceId}>
          {word.expected}
        </TranscriptWord>
        <span className="h-6" aria-hidden="true" />
      </span>
    )
  }

  if (word.kind === 'equivalent') {
    const note = word.note ? EQUIVALENCE_NOTES[word.note] : 'Accepted'
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex cursor-help flex-col items-center" tabIndex={0}>
            <TranscriptWord
              word={word}
              sentenceId={sentenceId}
              className="decoration-lake/60 underline decoration-dotted decoration-2 underline-offset-[5px]"
            >
              {word.expected}
            </TranscriptWord>
            <span className="text-muted-foreground flex h-6 items-center gap-1 text-sm">
              <span className="text-lake" aria-hidden="true">
                ≈
              </span>
              <span className="sr-only">accepted, you wrote </span>
              {word.actual}
            </span>
          </span>
        </TooltipTrigger>
        <TooltipContent>{note}. Not counted as an error.</TooltipContent>
      </Tooltip>
    )
  }

  const category = word.categories[0]
  const info = CATEGORIES[category]
  const labels = word.categories.map((name) => CATEGORIES[name].label).join(' and ')

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className={cn('inline-flex cursor-help flex-col items-center', info.className)} tabIndex={0}>
          <TranscriptWord word={word} sentenceId={sentenceId}>
            {word.expected === null ? (
              // An extra word: nothing in the transcript at this spot.
              <span className="text-muted-foreground" aria-hidden="true">
                +
              </span>
            ) : category === 'missing_word' ? (
              <span className="err-mark">{word.expected}</span>
            ) : (
              <MarkedWord segments={word.expected_segments} fallback={word.expected} />
            )}
          </TranscriptWord>
          <span className="text-muted-foreground flex h-6 items-center text-sm">
            <span className="sr-only">{labels}: you wrote </span>
            {word.actual === null ? (
              <span aria-hidden="true">–</span>
            ) : category === 'extra_word' ? (
              <span className="err-mark">{word.actual}</span>
            ) : (
              <MarkedWord segments={word.actual_segments} fallback={word.actual} />
            )}
            {word.actual === null && <span className="sr-only">nothing</span>}
          </span>
        </span>
      </TooltipTrigger>
      <TooltipContent>
        <span className="font-medium">{labels}.</span>{' '}
        {word.categories.map((name) => CATEGORIES[name].description).join(' ')}
      </TooltipContent>
    </Tooltip>
  )
}

/** Lists the kinds of error that occur in this result, each drawn with its mark. */
function Legend({ counts }: { counts: Attempt['error_counts'] }) {
  const present = CATEGORY_ORDER.filter((category) => (counts[category] ?? 0) > 0)
  if (present.length === 0) return null
  return (
    <ul className="flex flex-wrap gap-x-6 gap-y-2 border-t pt-4 text-sm" aria-label="Kinds of error">
      {present.map((category: ErrorCategory) => {
        const info = CATEGORIES[category]
        return (
          <li key={category} className={cn('flex items-center gap-2', info.className)}>
            <span className="err-mark px-1 font-medium" aria-hidden="true">
              {info.sample}
            </span>
            <span>{info.label}</span>
            <span className="text-muted-foreground tabular-nums">{counts[category]}</span>
          </li>
        )
      })}
    </ul>
  )
}

interface DiffViewProps {
  attempt: Attempt
}

/**
 * The result of a dictation: the transcript with each mistake marked by kind,
 * what I wrote under each mistake, a legend and a score.
 */
export function DiffView({ attempt }: DiffViewProps) {
  const percent = Math.round(attempt.accuracy * 100)
  const rightWords = attempt.words.filter((word) => word.kind !== 'error' && word.expected).length
  const totalWords = attempt.words.filter((word) => word.expected).length
  const extraWords = attempt.words.filter((word) => word.expected === null).length

  return (
    <div className="grid gap-6">
      <div className="flex items-end justify-between gap-6">
        <div>
          <p className="eyebrow mb-1">Accuracy</p>
          <p className="flex items-baseline gap-3">
            <motion.span
              className="numeral text-6xl"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
            >
              {percent}
              <span className="text-muted-foreground text-3xl">%</span>
            </motion.span>
            <span className="text-muted-foreground text-sm">
              {rightWords} of {totalWords} words
              {extraWords > 0 && `, ${extraWords} extra`}
            </span>
          </p>
        </div>
        <p
          className={cn(
            'rounded-full px-3 py-1 text-sm font-medium',
            attempt.passed ? 'bg-lake-soft text-lake-foreground' : 'bg-muted text-muted-foreground',
          )}
        >
          {attempt.passed
            ? percent === 100
              ? 'Täydellinen!'
              : 'Passed'
            : `Below ${Math.round(attempt.threshold * 100)}%: goes to review`}
        </p>
      </div>

      {/* Each word fades in a little after the one before it. */}
      <motion.p
        className="transcript flex flex-wrap items-start gap-x-2.5 gap-y-1"
        lang="fi"
        initial="hidden"
        animate="shown"
        variants={{ shown: { transition: { staggerChildren: 0.035 } } }}
      >
        {attempt.words.map((word, index) => (
          <motion.span
            key={index}
            variants={{
              hidden: { opacity: 0, y: 6 },
              shown: { opacity: 1, y: 0, transition: { duration: 0.28, ease: [0.22, 1, 0.36, 1] } },
            }}
          >
            <WordColumn word={word} sentenceId={attempt.sentence_id} />
          </motion.span>
        ))}
      </motion.p>

      <Legend counts={attempt.error_counts} />
    </div>
  )
}
