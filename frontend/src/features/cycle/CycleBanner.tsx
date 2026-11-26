import { ArrowRight } from 'lucide-react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { Kbd } from '@/components/Kbd'
import { Button } from '@/components/ui/button'
import { useShortcut } from '@/lib/shortcuts'

import { CYCLE_STEPS, useRestartSession, useUnfinishedSession } from './api'

/**
 * On the clip page: the way into the listening cycle. Offers to resume when a
 * session was left unfinished.
 */
export function CycleBanner({ clipId }: { clipId: number }) {
  const navigate = useNavigate()
  const unfinished = useUnfinishedSession(clipId)
  const restart = useRestartSession(clipId)
  const session = unfinished.data
  const open = () => void navigate(`/library/${clipId}/cycle`)

  useShortcut('c', open, {
    description: session ? 'Resume the listening cycle' : 'Start the listening cycle',
    group: 'Player',
  })

  const stepNumber = session ? CYCLE_STEPS.findIndex((step) => step.id === session.step) + 1 : 0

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
            ? 'You left this cycle unfinished.'
            : 'Gist, detail, reveal, dictate, final listen.'}
        </p>
      </div>
      <div className="flex items-center gap-2">
        {session && (
          <Button
            variant="ghost"
            className="text-feature-foreground hover:bg-feature-foreground/10 hover:text-feature-foreground"
            disabled={restart.isPending}
            onClick={() =>
              restart.mutate(undefined, {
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
          {session ? 'Resume' : 'Start the cycle'}
          <ArrowRight />
          <Kbd className="border-feature/25 text-feature/80 bg-transparent">C</Kbd>
        </Button>
      </div>
    </section>
  )
}
