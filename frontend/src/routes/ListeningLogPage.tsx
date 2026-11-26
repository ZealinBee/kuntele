import { Headphones, Play, Square, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'

import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import {
  useDashboard,
  useDeleteListening,
  useListeningLog,
  useLogListening,
  type ListeningEntry,
} from '@/features/dashboard/api'
import { RatioMeter } from '@/features/dashboard/charts'
import { formatFinnishDate } from '@/lib/dates'
import { formatDuration } from '@/lib/format'
import { cn } from '@/lib/utils'

const TIMER_KEY = 'kuuntele-listening-timer'

interface RunningTimer {
  /** When it was started, as a Date.now() timestamp. */
  startedAt: number
  source: string
}

function readTimer(): RunningTimer | null {
  try {
    const stored = localStorage.getItem(TIMER_KEY)
    return stored ? (JSON.parse(stored) as RunningTimer) : null
  } catch {
    return null
  }
}

function storeTimer(timer: RunningTimer | null) {
  try {
    if (timer) localStorage.setItem(TIMER_KEY, JSON.stringify(timer))
    else localStorage.removeItem(TIMER_KEY)
  } catch {
    // Without storage the timer still works until the page is closed.
  }
}

const today = () => new Date().toLocaleDateString('sv-SE') // "2026-11-26"

/**
 * A stopwatch for listening outside the app. The start time is kept in the
 * browser's storage, so the timer survives moving to another page or closing
 * the tab: start it, go and listen, come back and stop it.
 */
function Timer() {
  const logListening = useLogListening()
  const [timer, setTimer] = useState<RunningTimer | null>(readTimer)
  const [source, setSource] = useState('')
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!timer) return
    const ticker = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(ticker)
  }, [timer])

  const start = () => {
    const next = { startedAt: Date.now(), source: source.trim() || 'Listening' }
    storeTimer(next)
    setNow(next.startedAt)
    setTimer(next)
  }

  const stop = () => {
    if (!timer) return
    const minutes = Math.round((Date.now() - timer.startedAt) / 6000) / 10
    storeTimer(null)
    setTimer(null)
    if (minutes < 0.5) {
      toast('Less than half a minute: not logged.')
      return
    }
    logListening.mutate(
      { source: timer.source, minutes },
      {
        onSuccess: () => toast.success(`Logged ${Math.round(minutes)} minutes of ${timer.source}`),
        onError: (error) => toast.error(error.message),
      },
    )
  }

  const elapsed = timer ? Math.max(0, (now - timer.startedAt) / 1000) : 0

  return (
    <section className="bg-card shadow-soft rounded-2xl border p-6 md:p-7">
      <p className="eyebrow mb-1">Timer</p>
      <h2 className="mb-5 text-xl">Time a session</h2>
      {timer ? (
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="numeral text-6xl" aria-live="off">
              {formatDuration(elapsed)}
            </p>
            <p className="text-muted-foreground mt-2 text-sm">{timer.source}</p>
          </div>
          <Button onClick={stop} disabled={logListening.isPending}>
            <Square className="fill-current" />
            Stop and log
          </Button>
        </div>
      ) : (
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            start()
          }}
        >
          <div className="grid min-w-48 flex-1 gap-2">
            <Label htmlFor="timer-source">What are you listening to?</Label>
            <Input
              id="timer-source"
              placeholder="Yle Uutiset, a podcast, a series…"
              value={source}
              onChange={(event) => setSource(event.target.value)}
            />
          </div>
          <Button type="submit">
            <Play className="fill-current" />
            Start
          </Button>
        </form>
      )}
    </section>
  )
}

function ManualEntry() {
  const logListening = useLogListening()
  const [source, setSource] = useState('')
  const [minutes, setMinutes] = useState('')
  const [date, setDate] = useState(today)
  const amount = Number(minutes)
  const valid = source.trim() !== '' && amount > 0

  return (
    <section className="bg-card shadow-soft rounded-2xl border p-6 md:p-7">
      <p className="eyebrow mb-1">By hand</p>
      <h2 className="mb-5 text-xl">Add listening</h2>
      <form
        className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_6rem_9.5rem_auto] sm:items-end"
        onSubmit={(event) => {
          event.preventDefault()
          if (!valid) return
          logListening.mutate(
            { source: source.trim(), minutes: amount, logged_on: date },
            {
              onSuccess: () => {
                toast.success('Listening logged')
                setSource('')
                setMinutes('')
              },
              onError: (error) => toast.error(error.message),
            },
          )
        }}
      >
        <div className="grid gap-2">
          <Label htmlFor="log-source">Source</Label>
          <Input
            id="log-source"
            placeholder="Suomeksi-podcast"
            value={source}
            onChange={(event) => setSource(event.target.value)}
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="log-minutes">Minutes</Label>
          <Input
            id="log-minutes"
            type="number"
            inputMode="decimal"
            min={1}
            max={1440}
            value={minutes}
            onChange={(event) => setMinutes(event.target.value)}
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="log-date">Day</Label>
          <Input
            id="log-date"
            type="date"
            max={today()}
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
        </div>
        <Button type="submit" variant="outline" disabled={!valid || logListening.isPending}>
          Add
        </Button>
      </form>
    </section>
  )
}

function EntryRow({ entry }: { entry: ListeningEntry }) {
  const remove = useDeleteListening()
  const intensive = entry.kind === 'intensive'
  return (
    <li className="flex items-center gap-4 py-3">
      <span
        className={cn(
          'w-20 shrink-0 rounded-full px-2 py-0.5 text-center text-xs font-medium',
          intensive ? 'bg-muted text-muted-foreground' : 'bg-lake-soft text-lake-foreground',
        )}
      >
        {intensive ? 'Intensive' : 'Extensive'}
      </span>
      <div className="min-w-0 flex-1">
        {intensive && entry.clip_id !== null ? (
          <Link
            to={`/library/${entry.clip_id}`}
            className="block truncate text-sm underline-offset-2 hover:underline"
          >
            {entry.clip_title ?? 'A clip'}
          </Link>
        ) : (
          <p className="truncate text-sm">{entry.source}</p>
        )}
      </div>
      <span className="text-sm tabular-nums">{Math.round(entry.minutes)} min</span>
      {/* Time recorded by the app itself is not removable here. */}
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Delete ${entry.source}, ${Math.round(entry.minutes)} minutes`}
        disabled={intensive || remove.isPending}
        onClick={() => remove.mutate(entry.id, { onError: (error) => toast.error(error.message) })}
        className={cn('text-muted-foreground', intensive && 'invisible')}
      >
        <Trash2 />
      </Button>
    </li>
  )
}

function History() {
  const log = useListeningLog(30)

  if (log.isPending) {
    return (
      <div className="grid gap-3">
        {[0, 1, 2, 3].map((index) => (
          <Skeleton key={index} className="h-11" />
        ))}
      </div>
    )
  }
  if (log.isError) {
    return (
      <ErrorState title="Could not load the log" error={log.error} onRetry={() => log.refetch()} />
    )
  }
  if (log.data.length === 0) {
    return (
      <EmptyState
        icon={Headphones}
        title="No listening logged"
        description="Time a session or add minutes by hand. Time you spend working through clips in Kuuntele is added here by itself."
        className="py-8"
      />
    )
  }

  // Entries arrive newest first; group them by day in that order.
  const days = new Map<string, ListeningEntry[]>()
  for (const entry of log.data) {
    days.set(entry.logged_on, [...(days.get(entry.logged_on) ?? []), entry])
  }

  return (
    <div className="grid gap-6">
      {[...days.entries()].map(([day, entries]) => (
        <section key={day}>
          <h3 className="eyebrow mb-1 flex justify-between font-sans">
            <span>{day === today() ? 'Today' : formatFinnishDate(day)}</span>
            <span>{Math.round(entries.reduce((sum, entry) => sum + entry.minutes, 0))} min</span>
          </h3>
          <ul className="divide-y border-t">
            {entries.map((entry) => (
              <EntryRow key={entry.id} entry={entry} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

export function ListeningLogPage() {
  const dashboard = useDashboard()
  return (
    <>
      <PageHeader
        eyebrow="Kuuntelu"
        title="Listening log"
        description="Easy, high-volume listening outside the app: podcasts, Yle, television. It is compared with the intensive work you do in Kuuntele."
      />
      <div className="grid gap-5">
        <div className="grid gap-5 lg:grid-cols-2">
          <Timer />
          <section className="bg-card shadow-soft rounded-2xl border p-6 md:p-7">
            <p className="eyebrow mb-1">Balance</p>
            <h2 className="mb-5 text-xl">Extensive and intensive</h2>
            {dashboard.data ? (
              <RatioMeter ratio={dashboard.data.ratio} />
            ) : dashboard.isError ? (
              <p className="text-muted-foreground text-sm">Could not load the balance.</p>
            ) : (
              <Skeleton className="h-24" />
            )}
          </section>
        </div>
        <ManualEntry />
        <section className="mt-4">
          <h2 className="mb-5 text-2xl">Last 30 days</h2>
          <History />
        </section>
      </div>
    </>
  )
}
