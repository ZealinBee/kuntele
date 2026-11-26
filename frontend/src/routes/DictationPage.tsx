import { FileQuestion } from 'lucide-react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'

import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { DictationSession, itemsFromClip } from '@/features/dictation/DictationSession'
import { useClip } from '@/features/library/api'
import { PlayerProvider } from '@/features/player/PlayerContext'

/**
 * Free dictation practice on a clip. By default every sentence; a list of
 * sentence ids can be given as `?s=12,15,19` to practise only those.
 */
export function DictationPage() {
  const clipId = Number(useParams().clipId)
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const clip = useClip(clipId)
  const backToClip = () => void navigate(`/library/${clipId}`)

  if (clip.isPending) {
    return (
      <div className="mx-auto grid max-w-3xl gap-6">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-72 rounded-2xl" />
      </div>
    )
  }
  if (clip.isError) {
    return (
      <ErrorState
        title="Could not load this clip"
        error={clip.error}
        onRetry={() => clip.refetch()}
      />
    )
  }

  const requested = (searchParams.get('s') ?? '')
    .split(',')
    .map(Number)
    .filter((id) => Number.isInteger(id) && id > 0)
  const all = clip.data.sentences.map((sentence) => sentence.id)
  const sentenceIds = requested.length > 0 ? all.filter((id) => requested.includes(id)) : all

  if (clip.data.status !== 'ready' || sentenceIds.length === 0) {
    return (
      <EmptyState
        icon={FileQuestion}
        title="Nothing to dictate"
        description="This clip has no sentences to practise yet."
        action={
          <Button asChild>
            <Link to={`/library/${clipId}`}>Back to the clip</Link>
          </Button>
        }
      />
    )
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PlayerProvider key={clipId} src={`/api/clips/${clipId}/audio`}>
        <DictationSession
          items={itemsFromClip(clip.data, sentenceIds)}
          context="practice"
          onExit={backToClip}
        />
      </PlayerProvider>
    </div>
  )
}
