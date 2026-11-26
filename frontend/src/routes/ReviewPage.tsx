import { CalendarCheck, Play, Repeat2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'

import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { Kbd } from '@/components/Kbd'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { DictationSession, type DictationItem } from '@/features/dictation/DictationSession'
import { PlayerProvider } from '@/features/player/PlayerContext'
import { useReviewActions, useReviewSummary } from '@/features/review/api'
import { useShortcut } from '@/lib/shortcuts'

/** Put a list in random order (Fisher-Yates), without changing the original. */
function shuffled<T>(list: T[]): T[] {
  const copy = [...list]
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const other = Math.floor(Math.random() * (index + 1))
    ;[copy[index], copy[other]] = [copy[other], copy[index]]
  }
  return copy
}

/** "tomorrow", "in 3 days", "today at 14:30" */
function describeWhen(iso: string): string {
  const when = new Date(iso)
  const now = new Date()
  const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const days = Math.round((startOfDay(when).getTime() - startOfDay(now).getTime()) / 86_400_000)
  const time = when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  if (days <= 0) return `today at ${time}`
  if (days === 1) return `tomorrow at ${time}`
  return `in ${days} days`
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="bg-card shadow-soft rounded-2xl border p-6">
      <p className="eyebrow mb-2">{label}</p>
      <p className="numeral text-5xl">{value}</p>
    </div>
  )
}

export function ReviewPage() {
  const summary = useReviewSummary()
  const { fetchQueue, refreshSummary } = useReviewActions()
  // The sentences of the review in progress; null when not reviewing.
  const [session, setSession] = useState<DictationItem[] | null>(null)
  const [starting, setStarting] = useState(false)
  const dueCount = summary.data?.due_count ?? 0

  const start = async () => {
    if (starting || dueCount === 0) return
    setStarting(true)
    try {
      const queue = await fetchQueue()
      setSession(
        shuffled(queue).map((item) => ({
          sentence: item.sentence,
          clipId: item.clip_id,
          clipTitle: item.clip_title,
        })),
      )
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not load the review queue')
    } finally {
      setStarting(false)
    }
  }

  useShortcut('enter', () => void start(), {
    description: 'Start the review',
    group: 'Review',
    enabled: session === null && dueCount > 0,
  })

  if (session !== null && session.length > 0) {
    return (
      <div className="mx-auto max-w-3xl">
        <PlayerProvider>
          <DictationSession
            items={session}
            context="review"
            doneLabel="Done"
            onExit={() => {
              setSession(null)
              void refreshSummary()
            }}
          />
        </PlayerProvider>
      </div>
    )
  }

  const header = (
    <PageHeader
      eyebrow="Kertaus"
      title="Review"
      description="Sentences you found hard come back here, spaced out over time."
    />
  )

  if (summary.isPending) {
    return (
      <>
        {header}
        <div className="grid gap-5 sm:grid-cols-3">
          <Skeleton className="h-32 rounded-2xl" />
          <Skeleton className="h-32 rounded-2xl" />
          <Skeleton className="h-32 rounded-2xl" />
        </div>
      </>
    )
  }
  if (summary.isError) {
    return (
      <>
        {header}
        <ErrorState
          title="Could not load your reviews"
          error={summary.error}
          onRetry={() => summary.refetch()}
        />
      </>
    )
  }

  const { total_cards, next_due_at, reviewed_today } = summary.data

  if (total_cards === 0) {
    return (
      <>
        {header}
        <EmptyState
          icon={Repeat2}
          title="Nothing to review yet"
          description="When a dictation falls below your accuracy threshold, the sentence is scheduled for review and shows up here on the day it is due."
          action={
            <Button asChild variant="outline">
              <Link to="/library">Go to the library</Link>
            </Button>
          }
        />
      </>
    )
  }

  return (
    <>
      {header}
      <div className="grid gap-8">
        {dueCount > 0 ? (
          <section className="bg-feature text-feature-foreground shadow-lift flex flex-wrap items-end justify-between gap-6 rounded-2xl p-8 md:p-10">
            <div>
              <p className="text-xs font-medium tracking-[0.14em] uppercase opacity-70">Due now</p>
              <p className="mt-3 flex items-baseline gap-4">
                <span className="numeral text-8xl">{dueCount}</span>
                <span className="font-serif text-2xl">
                  {dueCount === 1 ? 'sentence' : 'sentences'}
                </span>
              </p>
              <p className="mt-2 text-sm opacity-70">
                One sentence at a time, in random order. Listen, write it, check.
              </p>
            </div>
            <Button
              size="lg"
              disabled={starting}
              onClick={() => void start()}
              className="bg-feature-foreground text-feature hover:bg-feature-foreground/90"
            >
              <Play className="fill-current" />
              {starting ? 'Loading…' : 'Start review'}
              <Kbd className="border-feature/25 text-feature/80 bg-transparent">↵</Kbd>
            </Button>
          </section>
        ) : (
          <EmptyState
            icon={CalendarCheck}
            title="All caught up"
            description={
              next_due_at
                ? `Nothing is due right now. The next sentence comes back ${describeWhen(next_due_at)}.`
                : 'Nothing is due right now.'
            }
            className="py-8"
          />
        )}

        <div className="grid gap-5 sm:grid-cols-3">
          <Stat label="Due now" value={dueCount} />
          <Stat label="Reviewed today" value={reviewed_today} />
          <Stat label="In review altogether" value={total_cards} />
        </div>
      </div>
    </>
  )
}
