import { AlertTriangle, ArrowLeft, FileQuestion, RotateCcw, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'

import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import {
  useClip,
  useDeleteClip,
  useRetryImport,
  useUpdateClip,
  type ClipDetail,
  type Sentence,
  type StudyStatus,
} from '@/features/library/api'
import { sourceLabel, STUDY_STATUS_LABELS } from '@/features/library/ClipCard'
import { DifficultyRating } from '@/features/library/DifficultyRating'
import { ImportProgress } from '@/features/library/ImportProgress'
import { ApiError } from '@/lib/api'
import { formatDuration, parseTags } from '@/lib/format'
import { cn } from '@/lib/utils'

function BackLink() {
  return (
    <Link
      to="/library"
      className="text-muted-foreground hover:text-foreground mb-6 inline-flex items-center gap-1.5 text-sm transition-colors"
    >
      <ArrowLeft className="size-4" strokeWidth={1.75} />
      Library
    </Link>
  )
}

/** The title, editable in place: click it, type, press Enter. */
function EditableTitle({ clip }: { clip: ClipDetail }) {
  const update = useUpdateClip(clip.id)
  // The parent passes key={clip.title}, so this starts over when the title changes.
  const [draft, setDraft] = useState(clip.title)

  const save = () => {
    const title = draft.trim()
    if (!title) return setDraft(clip.title)
    if (title !== clip.title) {
      update.mutate({ title }, { onError: (error) => toast.error(error.message) })
    }
  }

  return (
    <input
      aria-label="Title"
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
        if (event.key === 'Escape') {
          setDraft(clip.title)
          requestAnimationFrame(() => (event.target as HTMLInputElement).blur())
        }
      }}
      className="hover:bg-accent/60 focus:bg-card -mx-2 w-full rounded-lg bg-transparent px-2 py-1 font-serif text-4xl leading-tight font-medium tracking-tight outline-none focus:ring-2 focus:ring-(--ring)"
    />
  )
}

function ClipSettings({ clip }: { clip: ClipDetail }) {
  const update = useUpdateClip(clip.id)
  // The parent passes a key built from the tags, so this starts over when they change.
  const [tagDraft, setTagDraft] = useState(clip.tags.join(', '))
  const onError = (error: Error) => toast.error(error.message)

  const saveTags = () => {
    const tags = parseTags(tagDraft)
    if (tags.join(',') !== clip.tags.join(',')) update.mutate({ tags }, { onError })
  }

  return (
    <div className="grid gap-x-8 gap-y-5 sm:grid-cols-[auto_minmax(0,10rem)_minmax(0,1fr)]">
      <div className="grid gap-2">
        <Label asChild>
          <span>Difficulty</span>
        </Label>
        <DifficultyRating
          value={clip.difficulty}
          onChange={(difficulty) => update.mutate({ difficulty }, { onError })}
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="clip-status">Status</Label>
        <Select
          value={clip.study_status}
          onValueChange={(value) =>
            update.mutate({ study_status: value as StudyStatus }, { onError })
          }
        >
          <SelectTrigger id="clip-status" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(STUDY_STATUS_LABELS).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="clip-tags">Tags</Label>
        <Input
          id="clip-tags"
          placeholder="uutiset, puhekieli"
          value={tagDraft}
          onChange={(event) => setTagDraft(event.target.value)}
          onBlur={saveTags}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
          }}
        />
      </div>
    </div>
  )
}

/** Audio plus transcript. Clicking a sentence plays just that sentence. */
function Transcript({ clip }: { clip: ClipDetail }) {
  const audio = useRef<HTMLAudioElement>(null)
  const [activeId, setActiveId] = useState<number | null>(null)
  // When a single sentence is playing, playback stops at this time.
  const stopAt = useRef<number | null>(null)

  const playSentence = (sentence: Sentence) => {
    const element = audio.current
    if (!element) return
    element.currentTime = sentence.start_s
    stopAt.current = sentence.end_s
    void element.play()
  }

  const onTimeUpdate = () => {
    const element = audio.current
    if (!element) return
    const time = element.currentTime
    if (stopAt.current !== null && time >= stopAt.current) {
      element.pause()
      stopAt.current = null
    }
    const current = clip.sentences.find((s) => time >= s.start_s && time < s.end_s)
    setActiveId(current?.id ?? null)
  }

  return (
    <section>
      <audio
        ref={audio}
        controls
        preload="metadata"
        src={`/api/clips/${clip.id}/audio`}
        onTimeUpdate={onTimeUpdate}
        // Dragging the native scrubber cancels "stop at the end of the sentence".
        onSeeking={() => {
          const element = audio.current
          if (element && stopAt.current !== null && element.currentTime > stopAt.current) {
            stopAt.current = null
          }
        }}
        className="mb-8 w-full"
      />
      <ol className="grid gap-1">
        {clip.sentences.map((sentence) => (
          <li key={sentence.id}>
            <button
              type="button"
              onClick={() => playSentence(sentence)}
              className={cn(
                'hover:bg-accent/60 grid w-full grid-cols-[3.5rem_minmax(0,1fr)] items-baseline gap-3 rounded-lg px-3 py-1.5 text-left transition-colors duration-200',
                activeId === sentence.id && 'bg-lake-soft/60',
              )}
            >
              <span className="text-muted-foreground text-xs tabular-nums">
                {formatDuration(sentence.start_s)}
              </span>
              <span className="transcript" lang="fi">
                {sentence.text}
              </span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  )
}

function DeleteButton({ clip }: { clip: ClipDetail }) {
  const [open, setOpen] = useState(false)
  const remove = useDeleteClip()
  const navigate = useNavigate()

  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        <Trash2 />
        Delete
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-serif text-2xl font-medium">Delete this clip?</DialogTitle>
            <DialogDescription>
              “{clip.title}” will be removed with its audio, transcript and practice history. This
              cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Keep it
            </Button>
            <Button
              variant="destructive"
              disabled={remove.isPending}
              onClick={() =>
                remove.mutate(clip.id, {
                  onSuccess: () => {
                    toast.success('Clip deleted')
                    void navigate('/library')
                  },
                  onError: (error) => toast.error(error.message),
                })
              }
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

function FailedImport({ clip }: { clip: ClipDetail }) {
  const retry = useRetryImport()
  return (
    <div className="bg-card flex items-start gap-4 rounded-2xl border border-dashed p-6">
      <AlertTriangle className="text-destructive mt-0.5 size-5 shrink-0" strokeWidth={1.75} />
      <div className="min-w-0 flex-1">
        <p className="font-medium">The import failed</p>
        <p className="text-muted-foreground mt-1 text-sm">
          {clip.job?.error ?? 'Something went wrong.'}
        </p>
      </div>
      <Button
        variant="outline"
        size="sm"
        disabled={retry.isPending}
        onClick={() => retry.mutate(clip.id, { onError: (error) => toast.error(error.message) })}
      >
        <RotateCcw />
        Try again
      </Button>
    </div>
  )
}

export function ClipPage() {
  const id = Number(useParams().clipId)
  const clip = useClip(id)

  if (clip.isPending) {
    return (
      <>
        <BackLink />
        <Skeleton className="mb-3 h-4 w-32" />
        <Skeleton className="mb-8 h-11 w-2/3" />
        <Skeleton className="mb-8 h-14" />
        <div className="grid gap-3">
          {Array.from({ length: 8 }, (_, index) => (
            <Skeleton key={index} className="h-8" />
          ))}
        </div>
      </>
    )
  }

  if (clip.isError) {
    if (clip.error instanceof ApiError && clip.error.status === 404) {
      return (
        <EmptyState
          icon={FileQuestion}
          title="Clip not found"
          description="It may have been deleted."
          action={
            <Button asChild>
              <Link to="/library">Back to the library</Link>
            </Button>
          }
        />
      )
    }
    return (
      <>
        <BackLink />
        <ErrorState
          title="Could not load this clip"
          error={clip.error}
          onRetry={() => clip.refetch()}
        />
      </>
    )
  }

  const data = clip.data
  return (
    <>
      <BackLink />
      <header className="mb-8">
        <div className="flex items-center justify-between gap-4">
          <p className="eyebrow truncate">{sourceLabel(data)}</p>
          <DeleteButton clip={data} />
        </div>
        <EditableTitle key={data.title} clip={data} />
        {data.status === 'ready' && (
          <p className="text-muted-foreground mt-2 text-sm">
            {data.duration_s !== null && <>{formatDuration(data.duration_s)} · </>}
            {data.words_per_minute !== null && <>{Math.round(data.words_per_minute)} words per minute · </>}
            {data.sentence_count} sentences
            {data.transcription_model && <> · transcribed with {data.transcription_model}</>}
          </p>
        )}
      </header>

      {data.status === 'importing' && data.job && (
        <div className="bg-card shadow-soft rounded-2xl border p-6">
          <ImportProgress job={data.job} />
        </div>
      )}
      {data.status === 'failed' && <FailedImport clip={data} />}
      {data.status === 'ready' && (
        <div className="grid gap-10">
          <ClipSettings key={data.tags.join(',')} clip={data} />
          <Transcript clip={data} />
        </div>
      )}
    </>
  )
}
