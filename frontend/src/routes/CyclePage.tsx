import { useEffect, useRef } from 'react'
import { useParams } from 'react-router'

import { ErrorState } from '@/components/ErrorState'
import { Skeleton } from '@/components/ui/skeleton'
import { useStartSession, useUnfinishedSession } from '@/features/cycle/api'
import { CycleWorkspace } from '@/features/cycle/CycleWorkspace'
import { useClip } from '@/features/library/api'
import { PlayerProvider } from '@/features/player/PlayerContext'

/** The listening cycle for one clip. Opening the page resumes or starts a session. */
export function CyclePage() {
  const clipId = Number(useParams().clipId)
  const clip = useClip(clipId)
  const start = useStartSession(clipId)
  const { mutate: startSession } = start

  // Resume or start exactly once when the page opens.
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    startSession(undefined)
  }, [startSession])

  // The live session: every change made in the workspace updates this cache
  // entry. It becomes null once the session is completed, and then the copy
  // from when the page opened keeps the workspace (and its summary) on screen.
  const live = useUnfinishedSession(clipId)
  const session = live.data ?? start.data

  const error = clip.error ?? start.error
  if (error) {
    return (
      <ErrorState
        title="Could not open the listening cycle"
        error={error}
        onRetry={() => {
          void clip.refetch()
          startSession(undefined)
        }}
      />
    )
  }
  if (!clip.data || !start.data || !session) {
    return (
      <div className="grid gap-8">
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-16" />
        <Skeleton className="h-52 rounded-2xl" />
        <Skeleton className="h-40 rounded-2xl" />
      </div>
    )
  }

  return (
    <PlayerProvider key={clipId} src={`/api/clips/${clipId}/audio`}>
      <CycleWorkspace clip={clip.data} session={session} />
    </PlayerProvider>
  )
}
