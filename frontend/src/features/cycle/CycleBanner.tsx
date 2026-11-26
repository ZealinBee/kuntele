import { ArrowRight } from 'lucide-react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { Kbd } from '@/components/Kbd'
import { Button } from '@/components/ui/button'
import { formatDuration } from '@/lib/format'
import { useShortcut } from '@/lib/shortcuts'

import { CYCLE_STEPS, useDiscardSession, useUnfinishedSession } from './api'

/**
 * On the clip page: the way into the listening cycle. Offers to resume when a
 * session was left unfinished.
 */
export function CycleBanner({ clipId }: { clipId: number }) {
  const navigate = useNavigate()
  const unfinished = useUnfinishedSession(clipId)
  const discard = useDiscardSession(clipId)
  const session = unfinished.data
  const open = () => void navigate(`/library/${clipId}/cycle`)

  useShortcut('c', open, {
    description: session ? 'Resume the listening cycle' : 'Start the listening cycle',
    group: 'Player',
  })

  const stepNumber = session ? CYCLE_STEPS.findIndex((step) => step.id === session.step) + 1 : 0
  const excerpt =
    session && session.start_s !== null && session.end_s !== null
      ? ` on ${formatDuration(session.start_s)} – ${formatDuration(session.end_s)}`
      : ''

  return (
    <section className="bg-feature text-feature-foreground shadow-soft flex flex-wrap items-center justify-between gap-x-8 gap-y-4 rounded-2xl px-6 py-5">
      <div className="min-w-0">
        <p className="text-xs font-medium tracking-[0.14em] uppercase opacity-70">
          Kuuntelukierros
        </p>
        <p className="mt-1 font-serif text-xl">
          {session
            ? `Step ${stepNumber} of 5: ${CYCLE_STEPS[stepNumber - 1].name}`
            : 'Work through this clip in five passes'}
        </p>
        <p className="mt-1 text-sm opacity-70">
          {session
            ? `You left a cycle${excerpt} unfinished.`
            : 'Choose how much to work on, then: gist, detail, reveal, dictate, final listen.'}
        </p>
      </div>
      <div className="flex items-center gap-2">
        {session && (
          <Button
            variant="ghost"
            className="text-feature-foreground hover:bg-feature-foreground/10 hover:text-feature-foreground"
            disabled={discard.isPending}
            onClick={() =>
              // Discarding it leads to the setup screen, to choose a part again.
              discard.mutate(session.id, {
                onSuccess: open,
                onError: (error) => toast.error(error.message),
              })
            }
          >
            Start over
          </Button>
        )}
        <Button
          onClick={open}
          className="bg-feature-foreground text-feature hover:bg-feature-foreground/90"
        >
          {session ? 'Resume' : 'Start a cycle'}
          <ArrowRight />
          <Kbd className="border-feature/25 text-feature/80 bg-transparent">C</Kbd>
        </Button>
      </div>
    </section>
  )
}
