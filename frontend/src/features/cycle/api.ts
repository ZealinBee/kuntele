import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api, apiDelete, apiGet, apiPatch, apiPost } from '@/lib/api'

import type { Excerpt } from './excerpt'

export type CycleStep = 'gist' | 'detail' | 'reveal' | 'dictate' | 'final'

export const CYCLE_STEPS: { id: CycleStep; name: string; summary: string }[] = [
  { id: 'gist', name: 'Gist', summary: 'Listen once, no text' },
  { id: 'detail', name: 'Detail', summary: 'Flag what is hard' },
  { id: 'reveal', name: 'Reveal', summary: 'Read along' },
  { id: 'dictate', name: 'Dictate', summary: 'Write the hard ones' },
  { id: 'final', name: 'Final', summary: 'Listen once more' },
]

export interface CycleSession {
  id: number
  clip_id: number
  /** The part of the clip covered, in seconds; both null for the whole clip. */
  start_s: number | null
  end_s: number | null
  step: CycleStep
  status: 'active' | 'paused' | 'completed'
  /** My one-line summary after the first listen. */
  gist: string | null
  /** Self-rated comprehension after the final listen, 1 to 5. */
  comprehension_rating: number | null
  active_seconds: number
  /** Sentences marked as hard, in transcript order. */
  flagged_sentence_ids: number[]
  /** Sentences already dictated in this session. */
  dictated_sentence_ids: number[]
  /** Average accuracy of this session's dictations; null if there were none. */
  dictation_accuracy: number | null
  started_at: string
  completed_at: string | null
}

export interface SessionUpdate {
  step?: CycleStep
  gist?: string
  status?: 'active' | 'paused'
  add_active_seconds?: number
}

const sessionKey = (clipId: number) => ['cycle', clipId] as const

/** The clip's unfinished session, or null if there is nothing to resume. */
export function useUnfinishedSession(clipId: number) {
  return useQuery({
    queryKey: sessionKey(clipId),
    queryFn: () => apiGet<CycleSession | null>(`/clips/${clipId}/session`),
  })
}

/** Every session mutation returns the session, which replaces the cached copy. */
function useSessionMutation<TVariables>(
  clipId: number,
  request: (variables: TVariables) => Promise<CycleSession>,
) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: request,
    onSuccess: (session) => {
      // A completed session is no longer "the unfinished one".
      queryClient.setQueryData(sessionKey(clipId), session.status === 'completed' ? null : session)
      // The clip's study status changes when a session starts or completes.
      void queryClient.invalidateQueries({ queryKey: ['clips'] })
    },
  })
}

/** Resume the clip's unfinished session, or start a new one. */
export function useStartSession(clipId: number) {
  // The excerpt only matters for a new session; a resumed one keeps its own.
  return useSessionMutation(clipId, (excerpt: Excerpt | undefined) =>
    apiPost<CycleSession>(`/clips/${clipId}/session`, excerpt),
  )
}

/** Throw the unfinished session away, leaving the clip ready for a new one. */
export function useDiscardSession(clipId: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (sessionId: number) => apiDelete(`/sessions/${sessionId}`),
    onSuccess: () => queryClient.setQueryData(sessionKey(clipId), null),
  })
}

/** Where the next excerpt could begin: where the last finished one ended. */
export function useSuggestedStart(clipId: number) {
  return useQuery({
    queryKey: ['cycle', clipId, 'suggested-start'],
    queryFn: () => apiGet<{ start_s: number }>(`/clips/${clipId}/session/suggested-start`),
    // Always ask again: it changes whenever a cycle is completed.
    staleTime: 0,
    gcTime: 0,
  })
}

export function useUpdateSession(clipId: number, sessionId: number) {
  return useSessionMutation(clipId, (changes: SessionUpdate) =>
    apiPatch<CycleSession>(`/sessions/${sessionId}`, changes),
  )
}

export function useCompleteSession(clipId: number, sessionId: number) {
  return useSessionMutation(clipId, (rating: number) =>
    apiPost<CycleSession>(`/sessions/${sessionId}/complete`, { comprehension_rating: rating }),
  )
}

/** Mark or unmark a sentence as hard. */
export function useToggleFlag(clipId: number, sessionId: number) {
  return useSessionMutation(
    clipId,
    ({ sentenceId, flagged, source }: { sentenceId: number; flagged: boolean; source: string }) =>
      flagged
        ? api<CycleSession>(`/sessions/${sessionId}/flags`, {
            method: 'PUT',
            body: JSON.stringify({ sentence_id: sentenceId, source }),
          })
        : apiDelete<CycleSession>(`/sessions/${sessionId}/flags/${sentenceId}`),
  )
}
