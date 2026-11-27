import { ArrowRight, Clock, Flame, Headphones, Repeat2, Target } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'

import { ErrorState } from '@/components/ErrorState'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useDashboard, type Dashboard } from '@/features/dashboard/api'
import {
  AccuracyChart,
  ErrorsChart,
  ListeningChart,
  RatioMeter,
  SpeedChart,
} from '@/features/dashboard/charts'
import { CATEGORIES, CATEGORY_TIPS } from '@/features/dictation/categories'
import { useSettings } from '@/features/settings/api'
import { daysUntil, formatFinnishDate } from '@/lib/dates'
import { cn } from '@/lib/utils'

const CYCLE_STEPS = [
  { name: 'Gist', detail: 'Listen once with no text. What was it about?' },
  { name: 'Detail', detail: 'Listen again and flag the sentences that slip past you.' },
  { name: 'Reveal', detail: 'Read along with the transcript, word by word.' },
  { name: 'Dictate', detail: 'Write out the hard sentences and see exactly what you missed.' },
  { name: 'Final', detail: 'Listen one last time without text and rate how much you caught.' },
]

function CountdownCard() {
  const settings = useSettings()

  if (settings.isPending) {
    return <Skeleton className="h-56 rounded-2xl" />
  }
  if (settings.isError) {
    return (
      <ErrorState
        title="Could not load the countdown"
        error={settings.error}
        onRetry={() => settings.refetch()}
      />
    )
  }

  const days = daysUntil(settings.data.test_date)
  const date = formatFinnishDate(settings.data.test_date)

  return (
    <section
      aria-label="Countdown to the YKI test"
      className="bg-feature text-feature-foreground shadow-lift relative overflow-hidden rounded-2xl p-8 md:p-10"
    >
      {/* Ripples in the corner, echoing the logo. */}
      <svg
        viewBox="0 0 400 400"
        fill="none"
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -right-24 size-96 opacity-20"
      >
        {[60, 100, 140, 180].map((radius) => (
          <circle key={radius} cx="200" cy="200" r={radius} stroke="currentColor" />
        ))}
      </svg>

      <p className="text-xs font-medium tracking-[0.14em] uppercase opacity-70">YKI · keskitaso</p>
      {days > 0 ? (
        <div className="mt-4 flex flex-wrap items-end gap-x-5 gap-y-2">
          <span className="numeral text-8xl md:text-9xl">{days}</span>
          <div className="pb-2">
            <p className="font-serif text-2xl">{days === 1 ? 'day' : 'days'} to go</p>
            <p className="mt-1 text-sm opacity-70">
              Test on {date} · about {Math.round(days / 7)} weeks
            </p>
          </div>
        </div>
      ) : (
        <div className="mt-4">
          <p className="font-serif text-4xl">
            {days === 0 ? 'Today is the day. Onnea!' : 'The test date has passed.'}
          </p>
          <p className="mt-2 text-sm opacity-70">
            {days === 0 ? `YKI test, ${date}` : 'Set your next test date in Settings.'}
          </p>
        </div>
      )}
    </section>
  )
}

/** A card with a small heading, used for every panel below the countdown. */
function Panel({
  eyebrow,
  title,
  children,
  className,
}: {
  eyebrow: string
  title: string
  children: ReactNode
  className?: string
}) {
  return (
    <section className={cn('bg-card shadow-soft rounded-2xl border p-6 md:p-7', className)}>
      <p className="eyebrow mb-1">{eyebrow}</p>
      <h2 className="mb-5 text-xl">{title}</h2>
      {children}
    </section>
  )
}

function StatTile({
  icon: Icon,
  label,
  value,
  unit,
  to,
}: {
  icon: typeof Flame
  label: string
  value: number
  unit: string
  to?: string
}) {
  const body = (
    <>
      <p className="eyebrow flex items-center gap-2">
        <Icon className="text-lake size-3.5" strokeWidth={2} />
        {label}
      </p>
      <p className="mt-3 flex items-baseline gap-2">
        <span className="numeral text-5xl">{value}</span>
        <span className="text-muted-foreground text-sm">{unit}</span>
      </p>
    </>
  )
  const className = 'bg-card shadow-soft block rounded-2xl border p-6'
  return to ? (
    <Link to={to} className={cn(className, 'hover:border-birch transition-colors')}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  )
}

/** 45 -> "45 min", 200 -> "3 h 20 min" */
function formatMinutes(totalMinutes: number): string {
  const minutes = Math.round(totalMinutes)
  if (minutes < 60) return `${minutes} min`
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

/** All listening ever recorded, in hours and minutes once it passes an hour. */
function TotalTile({ total }: { total: Dashboard['total'] }) {
  const minutes = Math.round(total.extensive_minutes + total.intensive_minutes)
  const hours = Math.floor(minutes / 60)
  return (
    <Link
      to="/listening"
      className="bg-card shadow-soft hover:border-birch block rounded-2xl border p-6 transition-colors"
    >
      <p className="eyebrow flex items-center gap-2">
        <Clock className="text-lake size-3.5" strokeWidth={2} />
        Total listened
      </p>
      <p className="mt-3 flex items-baseline gap-2">
        {hours > 0 && (
          <>
            <span className="numeral text-5xl">{hours}</span>
            <span className="text-muted-foreground text-sm">h</span>
          </>
        )}
        <span className="numeral text-5xl">{minutes % 60}</span>
        <span className="text-muted-foreground text-sm">
          {hours > 0 ? 'min' : minutes === 1 ? 'minute' : 'minutes'}
        </span>
      </p>
      <p className="text-muted-foreground mt-2 text-xs">
        {formatMinutes(total.extensive_minutes)} extensive ·{' '}
        {formatMinutes(total.intensive_minutes)} intensive
      </p>
    </Link>
  )
}

function TodayRow({ today, total }: { today: Dashboard['today']; total: Dashboard['total'] }) {
  const minutes = Math.round(today.extensive_minutes + today.intensive_minutes)
  return (
    <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
      <StatTile
        icon={Repeat2}
        label="Reviews due"
        value={today.due_reviews}
        unit={today.due_reviews === 1 ? 'sentence' : 'sentences'}
        to="/review"
      />
      <StatTile
        icon={Headphones}
        label="Listened today"
        value={minutes}
        unit={minutes === 1 ? 'minute' : 'minutes'}
        to="/listening"
      />
      <TotalTile total={total} />
      <StatTile
        icon={Flame}
        label="Streak"
        value={today.streak_days}
        unit={today.streak_days === 1 ? 'day' : 'days'}
      />
    </div>
  )
}

/** This week's commonest mistakes, each with one piece of advice. */
function FocusCard({ focus }: { focus: Dashboard['focus'] }) {
  return (
    <Panel eyebrow="This week" title="Where to focus">
      {focus.length === 0 ? (
        <p className="text-muted-foreground text-sm leading-relaxed">
          No mistakes recorded in the last seven days. Dictate a few sentences and your commonest
          kinds of error will show up here with a tip for each.
        </p>
      ) : (
        <ul className="grid gap-5">
          {focus.map(({ category, count }) => (
            <li key={category} className={cn('flex gap-3', CATEGORIES[category].className)}>
              <Target className="text-lake mt-0.5 size-4 shrink-0" strokeWidth={2} />
              <div>
                <p className="font-medium">
                  <span className="err-mark px-1">{CATEGORIES[category].label}</span>
                  <span className="text-muted-foreground ml-2 text-sm font-normal">
                    {count} {count === 1 ? 'time' : 'times'}
                  </span>
                </p>
                <p className="text-muted-foreground mt-1 text-sm leading-relaxed">
                  {CATEGORY_TIPS[category]}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

function NoDataYet({ children }: { children: ReactNode }) {
  return <p className="text-muted-foreground py-8 text-center text-sm">{children}</p>
}

function GettingStarted() {
  return (
    <section className="bg-card shadow-soft rounded-2xl border p-8 md:p-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow mb-2">How it works</p>
          <h2 className="text-2xl">One clip, five passes</h2>
        </div>
        <Button asChild>
          <Link to="/library">
            Open the library
            <ArrowRight />
          </Link>
        </Button>
      </div>
      <ol className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-5">
        {CYCLE_STEPS.map((step, index) => (
          <li key={step.name} className="border-t pt-4">
            <span className="numeral text-lake text-2xl">{index + 1}</span>
            <p className="mt-2 font-medium">{step.name}</p>
            <p className="text-muted-foreground mt-1 text-sm leading-relaxed">{step.detail}</p>
          </li>
        ))}
      </ol>
    </section>
  )
}

function Statistics() {
  const dashboard = useDashboard()
  const settings = useSettings()

  if (dashboard.isPending) {
    return (
      <>
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((index) => (
            <Skeleton key={index} className="h-32 rounded-2xl" />
          ))}
        </div>
        <Skeleton className="h-80 rounded-2xl" />
      </>
    )
  }
  if (dashboard.isError) {
    return (
      <ErrorState
        title="Could not load your statistics"
        error={dashboard.error}
        onRetry={() => dashboard.refetch()}
      />
    )
  }

  const data = dashboard.data
  const hasDictations = data.accuracy.length > 0
  const hasErrors = data.errors_by_week.some((week) =>
    Object.entries(week).some(([key, value]) => key !== 'week_start' && Number(value) > 0),
  )
  const hasListening = data.listening.some((day) => day.extensive + day.intensive > 0)
  const brandNew = !hasDictations && !hasListening && data.today.due_reviews === 0

  return (
    <>
      <TodayRow today={data.today} total={data.total} />
      {brandNew && <GettingStarted />}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel eyebrow="Dictation" title="Accuracy over time">
          {hasDictations ? (
            <AccuracyChart
              points={data.accuracy}
              threshold={settings.data?.review_accuracy_threshold ?? 0.85}
            />
          ) : (
            <NoDataYet>Your accuracy appears here after your first dictation.</NoDataYet>
          )}
        </Panel>
        <FocusCard focus={data.focus} />
      </div>

      <Panel eyebrow="Dictation" title="Errors by kind, per week">
        {hasErrors ? (
          <ErrorsChart weeks={data.errors_by_week} />
        ) : (
          <NoDataYet>
            Mistakes are counted by kind each week, so you can see which patterns are improving.
          </NoDataYet>
        )}
      </Panel>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel eyebrow="Listening" title="Minutes per day">
          {hasListening ? (
            <ListeningChart days={data.listening} />
          ) : (
            <NoDataYet>Log some listening, or work through a clip, to fill this in.</NoDataYet>
          )}
        </Panel>
        <Panel eyebrow="Listening" title="Extensive and intensive">
          <RatioMeter ratio={data.ratio} />
        </Panel>
      </div>

      <Panel eyebrow="Clips" title="Speech rate against accuracy">
        {data.wpm_accuracy.length > 0 ? (
          <>
            <p className="text-muted-foreground -mt-3 mb-4 text-sm">
              One dot per clip. Dots high on the right are fast speech you can already handle.
            </p>
            <SpeedChart clips={data.wpm_accuracy} />
          </>
        ) : (
          <NoDataYet>Each clip you dictate from becomes a dot here.</NoDataYet>
        )}
      </Panel>
    </>
  )
}

export function DashboardPage() {
  return (
    <>
      <PageHeader
        eyebrow="Tänään"
        title="Dashboard"
        description="Your listening practice at a glance."
      />
      <div className="grid gap-5">
        <CountdownCard />
        <Statistics />
      </div>
    </>
  )
}
