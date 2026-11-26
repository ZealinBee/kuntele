import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'

import { ErrorState } from '@/components/ErrorState'
import { Skeleton } from '@/components/ui/skeleton'
import {
  useStartSession,
  useSuggestedStart,
  useUnfinishedSession,
  type CycleSession,
} from '@/features/cycle/api'
import { CycleSetup } from '@/features/cycle/CycleSetup'
import { CycleWorkspace } from '@/features/cycle/CycleWorkspace'
import { useClip } from '@/features/library/api'
import { PlayerProvider } from '@/features/player/PlayerContext'

/**
 * The listening cycle for one clip.
 *
 * If a session was left unfinished, it is resumed. Otherwise a setup screen
 * asks how much of the clip to work on, and the cycle starts from there.
 */
export function CyclePage() {
  const clipId = Number(useParams().clipId)
  const navigate = useNavigate()
  const clip = useClip(clipId)
  const unfinished = useUnfinishedSession(clipId)
  const suggested = useSuggestedStart(clipId)
  const start = useStartSession(clipId)
  const { mutate: startSession } = start

  // The session on screen. The server stops reporting it as "unfinished" once
  // it is completed, so it is remembered here to keep its summary visible.
  const [session, setSession] = useState<CycleSession | null>(null)
  if (unfinished.data && unfinished.data !== session) setSession(unfinished.data)

  // Coming back to a paused session marks it as active again.
  const resumed = useRef(false)
  const paused = unfinished.data?.status === 'paused'
  useEffect(() => {
    if (!paused || resumed.current) return
    resumed.current = true
    startSession(undefined)
  }, [paused, startSession])

  const error = clip.error ?? unfinished.error ?? suggested.error
  if (error) {
    return (
      <ErrorState
        title="Could not open the listening cycle"
        error={error}
        onRetry={() => {
          void clip.refetch()
          void unfinished.refetch()
          void suggested.refetch()
        }}
      />
    )
  }
  if (!clip.data || unfinished.isPending || !suggested.data) {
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
    // One player for both screens, so the audio is already loaded when the cycle starts.
    <PlayerProvider key={clipId} src={`/api/clips/${clipId}/audio`}>
      {session ? (
        <CycleWorkspace
          // A new session gets a fresh workspace.
          key={session.id}
          clip={clip.data}
          session={session}
          onDiscarded={() => {
            setSession(null)
            void suggested.refetch()
          }}
        />
      ) : (
        <CycleSetup
          clip={clip.data}
          suggestedStart={suggested.data.start_s}
          starting={start.isPending}
          onStart={(excerpt) =>
            startSession(excerpt, { onError: (failure) => toast.error(failure.message) })
          }
          onCancel={() => void navigate(`/library/${clipId}`)}
        />
      )}
    </PlayerProvider>
  )
}
