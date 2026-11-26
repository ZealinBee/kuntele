import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { apiDelete, apiGet, apiPatch, apiPost } from '@/lib/api'

/** What is known about one word of a transcript. */
export interface WordLookup {
  /** The word as written, without surrounding punctuation. */
  word: string
  /** Dictionary forms from Voikko; empty when Voikko is not installed. */
  lemmas: string[]
  /** The best single dictionary form. */
  lemma: string | null
  gloss: string | null
  note: string | null
  /** False when no Anthropic API key is configured. */
  ai_available: boolean
  /** Why there is no gloss, when asking Claude failed. */
  error: string | null
  /** Set when this word is already in the vocabulary. */
  saved_id: number | null
}

export interface VocabItem {
  id: number
  surface: string
  lemma: string | null
  gloss: string | null
  /** The sentence the word was saved from, and where to hear it. */
  context_text: string
  context_start_s: number | null
  context_end_s: number | null
  clip_id: number | null
  clip_title: string | null
  sentence_id: number | null
  created_at: string
}

const lookupKey = (sentenceId: number, wordIndex: number) =>
  ['word-lookup', sentenceId, wordIndex] as const

export function useWordLookup(sentenceId: number, wordIndex: number, enabled: boolean) {
  return useQuery({
    queryKey: lookupKey(sentenceId, wordIndex),
    queryFn: () => apiGet<WordLookup>(`/sentences/${sentenceId}/words/${wordIndex}`),
    enabled,
    // The server caches glosses for good; no need to ask again in this session.
    staleTime: Infinity,
  })
}

export function useVocabulary(search: string) {
  const query = search.trim()
  return useQuery({
    queryKey: ['vocabulary', query],
    queryFn: () =>
      apiGet<VocabItem[]>(query ? `/vocab?q=${encodeURIComponent(query)}` : '/vocab'),
    placeholderData: (previous) => previous,
  })
}

/** After the vocabulary changes, refresh its lists and every "saved" marker. */
function useRefreshVocabulary() {
  const queryClient = useQueryClient()
  return () => {
    void queryClient.invalidateQueries({ queryKey: ['vocabulary'] })
    void queryClient.invalidateQueries({ queryKey: ['word-lookup'] })
  }
}

export interface SaveWordRequest {
  sentence_id: number
  word_index: number
  lemma?: string | null
  gloss?: string | null
}

export function useSaveWord() {
  const refresh = useRefreshVocabulary()
  return useMutation({
    mutationFn: (request: SaveWordRequest) => apiPost<VocabItem>('/vocab', request),
    onSuccess: refresh,
  })
}

export function useUpdateWord() {
  const refresh = useRefreshVocabulary()
  return useMutation({
    mutationFn: ({ id, ...changes }: { id: number; lemma?: string; gloss?: string }) =>
      apiPatch<VocabItem>(`/vocab/${id}`, changes),
    onSuccess: refresh,
  })
}

export function useDeleteWord() {
  const refresh = useRefreshVocabulary()
  return useMutation({
    mutationFn: (id: number) => apiDelete(`/vocab/${id}`),
    onSuccess: refresh,
  })
}
