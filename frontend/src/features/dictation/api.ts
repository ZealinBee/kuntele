import { useMutation } from '@tanstack/react-query'

import { apiPost } from '@/lib/api'

export type ErrorCategory =
  | 'missing_word'
  | 'extra_word'
  | 'wrong_ending'
  | 'vowel_length'
  | 'consonant_length'
  | 'umlaut'
  | 'number'
  | 'wrong_word'

/** Why two different spellings were accepted as the same. */
export type EquivalenceNote =
  | 'spoken_or_written_form'
  | 'number_written_differently'
  | 'written_together_or_apart'

/** A piece of a word, and whether it is the same in the transcript and the answer. */
export type Segment = [text: string, same: boolean]

/** The verdict on one aligned position of the answer. */
export interface WordResult {
  kind: 'correct' | 'equivalent' | 'error'
  /** As written in the transcript; null for an extra word. */
  expected: string | null
  /** As I wrote it; null for a missing word. */
  actual: string | null
  categories: ErrorCategory[]
  note: EquivalenceNote | null
  expected_segments: Segment[]
  actual_segments: Segment[]
  reference_index: number | null
}

export interface Hints {
  word_count: boolean
  first_letters: boolean
  revealed_words: number
}

export interface Attempt {
  id: number
  sentence_id: number | null
  /** Share of words right, 0 to 1. */
  accuracy: number
  /** Whether the accuracy reaches the review threshold from Settings. */
  passed: boolean
  threshold: number
  reference_text: string
  answer_text: string
  words: WordResult[]
  error_counts: Partial<Record<ErrorCategory, number>>
  hints: Hints
  /** False once discarded because the transcript itself was wrong. */
  counted: boolean
  created_at: string
  /** For a review attempt: how it was rated and when the sentence comes back. */
  review: { rating: 'again' | 'hard' | 'good' | 'easy'; next_due: string; interval_days: number } | null
  /** True when this attempt put the sentence into the review queue. */
  queued_for_review: boolean
}

export type AttemptContext = 'cycle' | 'review' | 'practice'

export interface CheckRequest {
  sentence_id: number
  answer: string
  context: AttemptContext
  session_id?: number
  hints: Hints
  replay_count: number
  playback_speed: number
  duration_s?: number
}

export function useCheckDictation() {
  return useMutation({
    mutationFn: (request: CheckRequest) => apiPost<Attempt>('/dictation/check', request),
  })
}

/** Mark an attempt as not counting, because the transcript was wrong. */
export function useDiscardAttempt() {
  return useMutation({
    mutationFn: (attemptId: number) =>
      apiPost<Attempt>(`/dictation/attempts/${attemptId}/discard`),
  })
}

/** Claude's answer to "why did I get this wrong?". */
export interface Explanation {
  /** The sentence in standard written Finnish. */
  written_finnish: string
  /** Spoken-language reductions in the sentence. */
  reductions: { spoken: string; written: string; note: string }[]
  /** What the endings I missed mean. */
  endings: { word: string; explanation: string }[]
  listening_tip: string
  english: string
}

/** Ask for an explanation of an attempt. The server caches the answer. */
export function useExplainAttempt() {
  return useMutation({
    mutationFn: (attemptId: number) =>
      apiPost<Explanation>(`/dictation/attempts/${attemptId}/explain`),
  })
}
