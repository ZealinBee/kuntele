import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { apiGet, apiPatch } from '@/lib/api'

export type TranscriptionProvider = 'auto' | 'mlx' | 'faster_whisper' | 'openai' | 'groq'

export interface Settings {
  transcription_provider: TranscriptionProvider
  whisper_model: string
  playback_speed: number
  review_accuracy_threshold: number
  extensive_target_pct: number
  /** ISO date, e.g. "2027-01-16". */
  test_date: string
  theme: 'system' | 'light' | 'dark'
}

export interface SystemStatus {
  version: string
  apple_silicon: boolean
  ffmpeg: boolean
  yt_dlp: boolean
  voikko: boolean
  mlx_whisper: boolean
  faster_whisper: boolean
  anthropic_key: boolean
  openai_key: boolean
  groq_key: boolean
  claude_model: string
}

const settingsKey = ['settings'] as const

export function useSettings() {
  return useQuery({ queryKey: settingsKey, queryFn: () => apiGet<Settings>('/settings') })
}

export function useUpdateSettings() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (changes: Partial<Settings>) => apiPatch<Settings>('/settings', changes),
    onSuccess: (settings) => queryClient.setQueryData(settingsKey, settings),
  })
}

export function useSystemStatus() {
  return useQuery({
    queryKey: ['system-status'],
    queryFn: () => apiGet<SystemStatus>('/system/status'),
  })
}
