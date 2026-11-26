import { Check } from 'lucide-react'

import { cn } from '@/lib/utils'

import type { ImportJob, ImportStage } from './api'

const STAGE_LABELS: Record<ImportStage, string> = {
  download: 'Download',
  extract: 'Extract audio',
  transcribe: 'Transcribe',
  segment: 'Segment',
  done: 'Done',
}

type StageState = 'done' | 'current' | 'waiting'

function stageState(job: ImportJob, stage: ImportStage): StageState {
  const current = job.stage ? job.stages.indexOf(job.stage) : -1
  const index = job.stages.indexOf(stage)
  if (job.stage === 'done' || index < current) return 'done'
  return index === current ? 'current' : 'waiting'
}

/** The stages of an import, with the current one highlighted, and a progress bar. */
export function ImportProgress({ job }: { job: ImportJob }) {
  const percent = Math.round(job.progress * 100)
  const waiting = job.status === 'queued'

  return (
    <div>
      <ol className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        {job.stages.map((stage) => {
          const state = waiting ? 'waiting' : stageState(job, stage)
          return (
            <li
              key={stage}
              aria-current={state === 'current' ? 'step' : undefined}
              className={cn(
                'flex items-center gap-1.5',
                state === 'current' && 'text-foreground font-medium',
                state === 'done' && 'text-lake',
                state === 'waiting' && 'text-muted-foreground',
              )}
            >
              <span
                className={cn(
                  'flex size-3.5 items-center justify-center rounded-full border',
                  state === 'done' && 'border-lake bg-lake text-background',
                  state === 'current' && 'border-lake',
                  state === 'waiting' && 'border-input',
                )}
              >
                {state === 'done' && <Check className="size-2.5" strokeWidth={3} />}
                {state === 'current' && (
                  <span className="bg-lake size-1.5 animate-pulse rounded-full" />
                )}
              </span>
              {STAGE_LABELS[stage]}
            </li>
          )
        })}
      </ol>

      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-label="Import progress"
        className="bg-muted mt-3 h-1 overflow-hidden rounded-full"
      >
        <div
          className="bg-lake h-full rounded-full transition-[width] duration-700 ease-out"
          style={{ width: `${Math.max(percent, 2)}%` }}
        />
      </div>
      <p className="text-muted-foreground mt-2 flex justify-between gap-3 text-xs">
        <span className="min-w-0 truncate">
          {waiting ? 'Waiting for the import before it' : (job.message ?? 'Working')}
        </span>
        <span className="tabular-nums">{percent}%</span>
      </p>
    </div>
  )
}
