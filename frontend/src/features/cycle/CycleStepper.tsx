import { Check } from 'lucide-react'

import { cn } from '@/lib/utils'

import { CYCLE_STEPS, type CycleStep } from './api'

interface CycleStepperProps {
  current: CycleStep
  /** Jump to a step. Only steps already reached can be chosen. */
  onSelect: (step: CycleStep) => void
  /** The furthest step reached so far in this session. */
  reached: CycleStep
}

const indexOf = (step: CycleStep) => CYCLE_STEPS.findIndex((item) => item.id === step)

/** The five steps of the cycle, showing where I am and what is done. */
export function CycleStepper({ current, reached, onSelect }: CycleStepperProps) {
  const currentIndex = indexOf(current)
  const reachedIndex = Math.max(indexOf(reached), currentIndex)

  return (
    <nav aria-label="Steps of the listening cycle">
      <ol className="flex items-start">
        {CYCLE_STEPS.map((step, index) => {
          const done = index < currentIndex
          const isCurrent = index === currentIndex
          const available = index <= reachedIndex
          return (
            <li key={step.id} className="relative flex-1">
              {/* The line joining this step to the previous one. */}
              {index > 0 && (
                <span
                  aria-hidden="true"
                  className={cn(
                    'absolute top-4 right-1/2 h-px w-full -translate-y-1/2 transition-colors duration-500',
                    index <= currentIndex ? 'bg-lake' : 'bg-border',
                  )}
                />
              )}
              <button
                type="button"
                disabled={!available}
                aria-current={isCurrent ? 'step' : undefined}
                onClick={() => onSelect(step.id)}
                className="group relative flex w-full flex-col items-center gap-2 rounded-lg px-1 pb-1 text-center disabled:cursor-default"
              >
                <span
                  className={cn(
                    'bg-background flex size-8 items-center justify-center rounded-full border text-sm font-medium transition-colors duration-300',
                    done && 'border-lake bg-lake text-background',
                    isCurrent && 'border-lake text-lake ring-lake-soft ring-4',
                    !done && !isCurrent && 'text-muted-foreground',
                    available && !isCurrent && 'group-hover:border-lake',
                  )}
                >
                  {done ? <Check className="size-4" strokeWidth={2.5} /> : index + 1}
                </span>
                <span>
                  <span
                    className={cn(
                      'block text-sm font-medium',
                      !isCurrent && !done && 'text-muted-foreground',
                    )}
                  >
                    {step.name}
                  </span>
                  <span className="text-muted-foreground hidden text-xs md:block">
                    {step.summary}
                  </span>
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
