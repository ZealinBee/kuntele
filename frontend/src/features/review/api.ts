import { useQuery, useQueryClient } from '@tanstack/react-query'

import type { Sentence } from '@/features/library/api'
import { apiGet } from '@/lib/api'

export interface ReviewSummary {
  /** Sentences that can be reviewed now. */
  due_count: number
  total_cards: number
  /** When the next sentence becomes due, if none is due now. */
  next_due_at: string | null
  reviewed_today: number
}

/** A sentence that is due for review. */
export interface ReviewItem {
  card_id: number
  due: string
  reps: number
  lapses: number
  clip_id: number
  clip_title: string
  sentence: Sentence
}

const summaryKey = ['review', 'summary'] as const

export function useReviewSummary() {
  return useQuery({
    queryKey: summaryKey,
    queryFn: () => apiGet<ReviewSummary>('/review/summary'),
    // Cards become due as time passes, so look again now and then.
    refetchInterval: 5 * 60_000,
    refetchOnWindowFocus: true,
  })
}

/** Fetch the due sentences, and refresh the summary afterwards. */
export function useReviewActions() {
  const queryClient = useQueryClient()
  return {
    fetchQueue: () => apiGet<ReviewItem[]>('/review/queue'),
    refreshSummary: () => queryClient.invalidateQueries({ queryKey: summaryKey }),
  }
}
