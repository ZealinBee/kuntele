import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router'

import { ErrorState } from '@/components/ErrorState'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useSettings } from '@/features/settings/api'
import { daysUntil, formatFinnishDate } from '@/lib/dates'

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
          <p className="font-serif text-4xl">{days === 0 ? 'Today is the day. Onnea!' : 'The test date has passed.'}</p>
          <p className="mt-2 text-sm opacity-70">
            {days === 0 ? `YKI test, ${date}` : 'Set your next test date in Settings.'}
          </p>
        </div>
      )}
    </section>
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

      <div className="grid gap-8">
        <CountdownCard />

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
      </div>
    </>
  )
}
