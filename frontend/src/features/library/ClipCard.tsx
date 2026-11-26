import { AlertTriangle, Clock, Gauge, RotateCcw, Trash2 } from 'lucide-react'
import { Link } from 'react-router'
import { toast } from 'sonner'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { formatDuration, hostnameOf } from '@/lib/format'
import { cn } from '@/lib/utils'

import { useDeleteClip, useRetryImport, type Clip, type StudyStatus } from './api'
import { DifficultyBars } from './DifficultyRating'
import { ImportProgress } from './ImportProgress'

export const STUDY_STATUS_LABELS: Record<StudyStatus, string> = {
  new: 'New',
  in_progress: 'In progress',
  completed: 'Completed',
}

/** Where the clip came from, in a few words. */
export function sourceLabel(clip: Clip): string {
  if (clip.source_type === 'url' && clip.source_url) return hostnameOf(clip.source_url)
  return clip.original_filename ?? 'Uploaded file'
}

const cardClass =
  'bg-card shadow-soft flex h-full flex-col rounded-2xl border p-5 transition-[box-shadow,transform,border-color] duration-300 ease-(--ease-calm)'

function CardHeading({ clip }: { clip: Clip }) {
  return (
    <>
      <p className="eyebrow truncate">{sourceLabel(clip)}</p>
      <h3 className="mt-2 line-clamp-2 text-xl leading-snug break-words">{clip.title}</h3>
    </>
  )
}

function ReadyCard({ clip }: { clip: Clip }) {
  return (
    <Link
      to={`/library/${clip.id}`}
      className={cn(cardClass, 'group hover:border-birch hover:shadow-lift hover:-translate-y-0.5')}
    >
      <CardHeading clip={clip} />

      <dl className="text-muted-foreground mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        {clip.duration_s !== null && (
          <div className="flex items-center gap-1.5">
            <dt className="sr-only">Length</dt>
            <Clock className="size-3.5" strokeWidth={1.75} />
            <dd className="tabular-nums">{formatDuration(clip.duration_s)}</dd>
          </div>
        )}
        {clip.words_per_minute !== null && (
          <div className="flex items-center gap-1.5">
            <dt className="sr-only">Speed</dt>
            <Gauge className="size-3.5" strokeWidth={1.75} />
            <dd className="tabular-nums">{Math.round(clip.words_per_minute)} wpm</dd>
          </div>
        )}
        <div>
          <dt className="sr-only">Sentences</dt>
          <dd>{clip.sentence_count} sentences</dd>
        </div>
      </dl>

      <div className="mt-auto flex flex-wrap items-center gap-2 pt-5">
        <Badge variant={clip.study_status === 'new' ? 'outline' : 'secondary'}>
          {STUDY_STATUS_LABELS[clip.study_status]}
        </Badge>
        {clip.tags.map((tag) => (
          <Badge key={tag} variant="outline" className="text-muted-foreground font-normal">
            {tag}
          </Badge>
        ))}
        <DifficultyBars value={clip.difficulty} className="ml-auto" />
      </div>
    </Link>
  )
}

function ImportingCard({ clip }: { clip: Clip }) {
  return (
    <div className={cardClass} aria-busy="true">
      <CardHeading clip={clip} />
      <div className="mt-auto pt-5">{clip.job && <ImportProgress job={clip.job} />}</div>
    </div>
  )
}

function FailedCard({ clip }: { clip: Clip }) {
  const retry = useRetryImport()
  const remove = useDeleteClip()
  const onError = (error: Error) => toast.error(error.message)

  return (
    <div className={cn(cardClass, 'border-dashed')}>
      <CardHeading clip={clip} />
      <div className="mt-4 flex items-start gap-2 text-sm">
        <AlertTriangle className="text-destructive mt-0.5 size-4 shrink-0" strokeWidth={1.75} />
        <p>
          <span className="font-medium">Import failed. </span>
          <span className="text-muted-foreground">
            {clip.job?.error ?? 'Something went wrong.'}
          </span>
        </p>
      </div>
      <div className="mt-auto flex gap-2 pt-5">
        <Button
          size="sm"
          variant="outline"
          disabled={retry.isPending}
          onClick={() => retry.mutate(clip.id, { onError })}
        >
          <RotateCcw />
          Try again
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={remove.isPending}
          onClick={() => remove.mutate(clip.id, { onError })}
        >
          <Trash2 />
          Remove
        </Button>
      </div>
    </div>
  )
}

export function ClipCard({ clip }: { clip: Clip }) {
  if (clip.status === 'importing') return <ImportingCard clip={clip} />
  if (clip.status === 'failed') return <FailedCard clip={clip} />
  return <ReadyCard clip={clip} />
}
