import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import type { ErrorCategory } from '@/features/dictation/api'
import { apiDelete, apiGet, apiPost } from '@/lib/api'

export interface Dashboard {
  today: {
    due_reviews: number
    extensive_minutes: number
    intensive_minutes: number
    /** Consecutive days with any practice. */
    streak_days: number
  }
  /** All listening ever recorded. */
  total: {
    extensive_minutes: number
    intensive_minutes: number
  }
  /** Average dictation accuracy per day (days without dictation are absent). */
  accuracy: { date: string; accuracy: number; attempts: number }[]
  /** Error counts per category for each of the last eight weeks. */
  errors_by_week: ({ week_start: string } & Record<ErrorCategory, number>)[]
  /** Minutes per day for the last 30 days. */
  listening: { date: string; extensive: number; intensive: number }[]
  ratio: {
    /** How many days the figures cover. */
    days: number
    extensive_minutes: number
    intensive_minutes: number
    /** Null until there is any listening to compare. */
    extensive_pct: number | null
    target_pct: number
  }
  /** One point per clip: how fast the speech is against how well I dictated it. */
  wpm_accuracy: {
    clip_id: number
    title: string
    words_per_minute: number
    accuracy: number
    attempts: number
  }[]
  /** The commonest kinds of mistake in the last week (at most two). */
  focus: { category: ErrorCategory; count: number }[]
}

export function useDashboard() {
  return useQuery({ queryKey: ['dashboard'], queryFn: () => apiGet<Dashboard>('/dashboard') })
}

// --- Listening log -----------------------------------------------------------

export interface ListeningEntry {
  id: number
  kind: 'extensive' | 'intensive'
  source: string
  minutes: number
  note: string | null
  /** ISO date. */
  logged_on: string
  clip_id: number | null
  clip_title: string | null
  created_at: string
}

export interface NewListeningEntry {
  source: string
  minutes: number
  logged_on?: string
  note?: string
}

export function useListeningLog(days = 30) {
  return useQuery({
    queryKey: ['listening', days],
    queryFn: () => apiGet<ListeningEntry[]>(`/listening?days=${days}`),
  })
}

/** The log and the dashboard both show listening time; refresh both. */
function useRefreshListening() {
  const queryClient = useQueryClient()
  return () => {
    void queryClient.invalidateQueries({ queryKey: ['listening'] })
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
  }
}

export function useLogListening() {
  const refresh = useRefreshListening()
  return useMutation({
    mutationFn: (entry: NewListeningEntry) => apiPost<ListeningEntry>('/listening', entry),
    onSuccess: refresh,
  })
}

export function useDeleteListening() {
  const refresh = useRefreshListening()
  return useMutation({
    mutationFn: (id: number) => apiDelete(`/listening/${id}`),
    onSuccess: refresh,
  })
}
