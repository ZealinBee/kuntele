import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api, apiDelete, apiGet, apiPatch, apiPost } from '@/lib/api'
import type { TranscriptionProvider } from '@/features/settings/api'

export type ClipStatus = 'importing' | 'ready' | 'failed'
export type StudyStatus = 'new' | 'in_progress' | 'completed'
export type ImportStage = 'download' | 'extract' | 'transcribe' | 'segment' | 'done'

export interface ImportJob {
  id: number
  status: 'queued' | 'running' | 'succeeded' | 'failed'
  stage: ImportStage | null
  /** The stages this import goes through, in order. */
  stages: ImportStage[]
  /** Overall progress, 0 to 1. */
  progress: number
  message: string | null
  error: string | null
}

export interface Clip {
  id: number
  title: string
  source_type: 'upload' | 'url'
  source_url: string | null
  original_filename: string | null
  status: ClipStatus
  study_status: StudyStatus
  duration_s: number | null
  words_per_minute: number | null
  /** My own rating, 1 (easy) to 5 (hard). */
  difficulty: number | null
  tags: string[]
  sentence_count: number
  transcription_provider: string | null
  transcription_model: string | null
  created_at: string
  /** Present while importing or after a failed import. */
  job: ImportJob | null
}

export interface Word {
  text: string
  start: number
  end: number
  prob: number | null
}

export interface Sentence {
  id: number
  position: number
  start_s: number
  end_s: number
  text: string
  words: Word[]
  edited: boolean
}

export interface ClipDetail extends Clip {
  sentences: Sentence[]
}

export interface ClipFilters {
  q?: string
  tag?: string
  difficulty?: number
  study_status?: StudyStatus
}

export interface TagCount {
  name: string
  count: number
}

export interface ClipUpdate {
  title?: string
  difficulty?: number | null
  study_status?: StudyStatus
  tags?: string[]
}

const POLL_MS = 1000

const keys = {
  all: ['clips'] as const,
  list: (filters: ClipFilters) => ['clips', 'list', filters] as const,
  detail: (id: number) => ['clips', 'detail', id] as const,
  tags: ['tags'] as const,
}

function toQueryString(filters: ClipFilters): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') params.set(key, String(value))
  }
  const query = params.toString()
  return query ? `?${query}` : ''
}

export function useClips(filters: ClipFilters = {}) {
  return useQuery({
    queryKey: keys.list(filters),
    queryFn: () => apiGet<Clip[]>(`/clips${toQueryString(filters)}`),
    // Keep the previous results on screen while a new search loads.
    placeholderData: (previous) => previous,
    // While anything is importing, poll so the progress bars move.
    refetchInterval: (query) =>
      query.state.data?.some((clip) => clip.status === 'importing') ? POLL_MS : false,
  })
}

export function useClip(id: number) {
  return useQuery({
    queryKey: keys.detail(id),
    queryFn: () => apiGet<ClipDetail>(`/clips/${id}`),
    refetchInterval: (query) => (query.state.data?.status === 'importing' ? POLL_MS : false),
  })
}

export function useTags() {
  return useQuery({ queryKey: keys.tags, queryFn: () => apiGet<TagCount[]>('/tags') })
}

/** After any change to clips, refresh every clip list, clip page and the tag list. */
function useRefreshLibrary() {
  const queryClient = useQueryClient()
  return () => {
    void queryClient.invalidateQueries({ queryKey: keys.all })
    void queryClient.invalidateQueries({ queryKey: keys.tags })
  }
}

export interface UploadRequest {
  file: File
  title?: string
  provider?: TranscriptionProvider
  tags: string[]
}

export function useUploadClip() {
  const refresh = useRefreshLibrary()
  return useMutation({
    mutationFn: ({ file, title, provider, tags }: UploadRequest) => {
      const form = new FormData()
      form.set('file', file)
      if (title) form.set('title', title)
      if (provider) form.set('provider', provider)
      form.set('tags', JSON.stringify(tags))
      return api<Clip>('/clips/upload', { method: 'POST', body: form })
    },
    onSuccess: refresh,
  })
}

export interface UrlImportRequest {
  url: string
  title?: string
  provider?: TranscriptionProvider
  tags: string[]
}

export function useImportUrl() {
  const refresh = useRefreshLibrary()
  return useMutation({
    mutationFn: (request: UrlImportRequest) => apiPost<Clip>('/clips/import-url', request),
    onSuccess: refresh,
  })
}

export function useUpdateClip(id: number) {
  const refresh = useRefreshLibrary()
  return useMutation({
    mutationFn: (changes: ClipUpdate) => apiPatch<Clip>(`/clips/${id}`, changes),
    onSuccess: refresh,
  })
}

export function useDeleteClip() {
  const refresh = useRefreshLibrary()
  return useMutation({
    mutationFn: (id: number) => apiDelete(`/clips/${id}`),
    onSuccess: refresh,
  })
}

export function useRetryImport() {
  const refresh = useRefreshLibrary()
  return useMutation({
    mutationFn: (id: number) => apiPost<Clip>(`/clips/${id}/retry`),
    onSuccess: refresh,
  })
}

// --- Transcript editing ------------------------------------------------------
// Each of these returns the whole clip, which replaces the cached copy.

function useTranscriptMutation<TVariables>(
  clipId: number,
  request: (variables: TVariables) => Promise<ClipDetail>,
) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: request,
    onSuccess: (clip) => {
      queryClient.setQueryData(keys.detail(clipId), clip)
      // Sentence counts and speech rate on the library cards may have changed.
      void queryClient.invalidateQueries({ queryKey: ['clips', 'list'] })
    },
  })
}

export interface SentenceUpdate {
  sentenceId: number
  text?: string
  start_s?: number
  end_s?: number
}

/** Correct a sentence's text and/or move its start and end. */
export function useUpdateSentence(clipId: number) {
  return useTranscriptMutation(clipId, ({ sentenceId, ...changes }: SentenceUpdate) =>
    apiPatch<ClipDetail>(`/sentences/${sentenceId}`, changes),
  )
}

/**
 * Correct a sentence's text when the clip is not known in advance (dictation
 * and review, where sentences can come from any clip). Returns the whole clip.
 */
export function useFixSentenceText() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ sentenceId, text }: { sentenceId: number; text: string }) =>
      apiPatch<ClipDetail>(`/sentences/${sentenceId}`, { text }),
    onSuccess: (clip) => {
      queryClient.setQueryData(keys.detail(clip.id), clip)
      void queryClient.invalidateQueries({ queryKey: ['clips', 'list'] })
    },
  })
}

/** Join a sentence with the one after it. */
export function useMergeSentence(clipId: number) {
  return useTranscriptMutation(clipId, (sentenceId: number) =>
    apiPost<ClipDetail>(`/sentences/${sentenceId}/merge-next`),
  )
}

/** Split a sentence in two; `wordIndex` is the first word of the second part. */
export function useSplitSentence(clipId: number) {
  return useTranscriptMutation(
    clipId,
    ({ sentenceId, wordIndex }: { sentenceId: number; wordIndex: number }) =>
      apiPost<ClipDetail>(`/sentences/${sentenceId}/split`, { word_index: wordIndex }),
  )
}
