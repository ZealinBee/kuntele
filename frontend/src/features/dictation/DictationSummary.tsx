import { Check, RotateCcw } from 'lucide-react'

import { Button } from '@/components/ui/button'
import type { Sentence } from '@/features/library/api'
import { cn } from '@/lib/utils'

import type { Attempt, ErrorCategory } from './api'
import { CATEGORIES, CATEGORY_ORDER } from './categories'

interface DictationSummaryProps {
  sentences: Sentence[]
  /** The latest counted attempt for each sentence, by sentence id. */
  attempts: Map<number, Attempt>
  onPracticeMissed: (sentenceIds: number[]) => void
  onDone: () => void
  doneLabel: string
}

/** Shown after the last sentence: the overall score and where the mistakes were. */
export function DictationSummary({
  sentences,
  attempts,
  onPracticeMissed,
  onDone,
  doneLabel,
}: DictationSummaryProps) {
  const done = sentences.filter((sentence) => attempts.has(sentence.id))
  const results = done.map((sentence) => attempts.get(sentence.id)!)
  const average =
    results.length > 0
      ? results.reduce((sum, attempt) => sum + attempt.accuracy, 0) / results.length
      : 0
  const missed = done.filter((sentence) => !attempts.get(sentence.id)!.passed)

  const totals = new Map<ErrorCategory, number>()
  for (const attempt of results) {
    for (const [category, count] of Object.entries(attempt.error_counts)) {
      const key = category as ErrorCategory
      totals.set(key, (totals.get(key) ?? 0) + (count ?? 0))
    }
  }
  const categories = CATEGORY_ORDER.filter((category) => totals.has(category)).sort(
    (first, second) => totals.get(second)! - totals.get(first)!,
  )

  return (
    <div className="grid gap-8">
      <div>
        <p className="eyebrow mb-2">Valmis</p>
        <h2 className="text-3xl">Dictation complete</h2>
      </div>

      <div className="grid gap-6 sm:grid-cols-3">
        <div className="bg-card shadow-soft rounded-2xl border p-6">
          <p className="eyebrow mb-2">Average accuracy</p>
          <p className="numeral text-5xl">
            {Math.round(average * 100)}
            <span className="text-muted-foreground text-2xl">%</span>
          </p>
        </div>
        <div className="bg-card shadow-soft rounded-2xl border p-6">
          <p className="eyebrow mb-2">Sentences</p>
          <p className="numeral text-5xl">{results.length}</p>
        </div>
        <div className="bg-card shadow-soft rounded-2xl border p-6">
          <p className="eyebrow mb-2">Going to review</p>
          <p className="numeral text-5xl">{missed.length}</p>
        </div>
      </div>

      {categories.length > 0 && (
        <section>
          <h3 className="mb-3 text-xl">What tripped you up</h3>
          <ul className="grid gap-2 sm:grid-cols-2">
            {categories.map((category) => {
              const info = CATEGORIES[category]
              return (
                <li key={category} className={cn('flex items-baseline gap-3', info.className)}>
                  <span className="err-mark w-12 px-1 text-center font-medium" aria-hidden="true">
                    {info.sample}
                  </span>
                  <span className="font-medium">{info.label}</span>
                  <span className="text-muted-foreground tabular-nums">×{totals.get(category)}</span>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      <section>
        <h3 className="mb-3 text-xl">Sentence by sentence</h3>
        <ol className="divide-y">
          {done.map((sentence) => {
            const attempt = attempts.get(sentence.id)!
            return (
              <li key={sentence.id} className="flex items-baseline gap-4 py-2.5">
                <span
                  className={cn(
                    'w-12 shrink-0 text-right text-sm font-medium tabular-nums',
                    attempt.passed ? 'text-lake' : 'text-muted-foreground',
                  )}
                >
                  {Math.round(attempt.accuracy * 100)}%
                </span>
                <span className="transcript min-w-0 text-base" lang="fi">
                  {sentence.text}
                </span>
              </li>
            )
          })}
        </ol>
      </section>

      <div className="flex flex-wrap gap-3">
        <Button onClick={onDone}>
          <Check />
          {doneLabel}
        </Button>
        {missed.length > 0 && (
          <Button variant="outline" onClick={() => onPracticeMissed(missed.map((s) => s.id))}>
            <RotateCcw />
            Practice the {missed.length} missed again
          </Button>
        )}
      </div>
    </div>
  )
}
