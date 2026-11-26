import { Check, Download, Minus, Monitor, Moon, Sun } from 'lucide-react'
import type { ReactNode } from 'react'
import { toast } from 'sonner'

import { ErrorState } from '@/components/ErrorState'
import { PageHeader } from '@/components/PageHeader'
import { SegmentedControl, type SegmentOption } from '@/components/SegmentedControl'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import {
  useSettings,
  useSystemStatus,
  useUpdateSettings,
  type Settings,
  type SystemStatus,
  type TranscriptionProvider,
} from '@/features/settings/api'
import { useTheme, type Theme } from '@/lib/theme'
import { cn } from '@/lib/utils'

const THEMES: SegmentOption<Theme>[] = [
  { value: 'system', label: 'System', icon: Monitor },
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
]

function Section({
  title,
  description,
  children,
}: {
  title: string
  description: string
  children: ReactNode
}) {
  return (
    <section className="grid gap-x-10 gap-y-4 border-t py-8 md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
      <div>
        <h2 className="text-xl">{title}</h2>
        <p className="text-muted-foreground mt-1 text-sm leading-relaxed">{description}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  )
}

function ThemePicker() {
  const { theme, setTheme } = useTheme()
  const updateSettings = useUpdateSettings()

  const choose = (next: Theme) => {
    setTheme(next)
    // Also saved on the server so the choice can follow me to another device later.
    updateSettings.mutate({ theme: next })
  }

  return <SegmentedControl label="Theme" options={THEMES} value={theme} onChange={choose} />
}

function TestDateField() {
  const settings = useSettings()
  const updateSettings = useUpdateSettings()

  if (settings.isPending) return <Skeleton className="h-9 w-48" />
  if (settings.isError) {
    return (
      <ErrorState
        title="Could not load your settings"
        error={settings.error}
        onRetry={() => settings.refetch()}
      />
    )
  }

  return (
    <div className="grid max-w-xs gap-2">
      <Label htmlFor="test-date">Test date</Label>
      <Input
        id="test-date"
        type="date"
        defaultValue={settings.data.test_date}
        onChange={(event) => {
          const value = event.target.value
          if (!value) return
          updateSettings.mutate(
            { test_date: value },
            {
              onSuccess: () => toast.success('Test date saved'),
              onError: (error) => toast.error(error.message),
            },
          )
        }}
      />
    </div>
  )
}

/** One line of the system status list. Uses an icon and words, not colour alone. */
function StatusRow({ ok, label, detail }: { ok: boolean; label: string; detail: string }) {
  return (
    <li className="flex items-start gap-3 py-3">
      <span
        className={cn(
          'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full',
          ok ? 'bg-lake-soft text-lake-foreground' : 'bg-muted text-muted-foreground',
        )}
      >
        {ok ? <Check className="size-3" strokeWidth={2.5} /> : <Minus className="size-3" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{label}</p>
        <p className="text-muted-foreground text-sm">{detail}</p>
      </div>
      <span className="text-muted-foreground text-xs">{ok ? 'Ready' : 'Not set up'}</span>
    </li>
  )
}

function statusRows(status: SystemStatus) {
  const localWhisper = status.mlx_whisper || status.faster_whisper
  return [
    {
      ok: status.ffmpeg,
      label: 'ffmpeg',
      detail: status.ffmpeg
        ? 'Extracts and normalizes audio.'
        : 'Needed for every import. Install with: brew install ffmpeg',
    },
    {
      ok: status.yt_dlp,
      label: 'yt-dlp',
      detail: status.yt_dlp
        ? 'Downloads audio from Yle Areena, YouTube and other sites.'
        : 'Needed to import from a link. Install with: brew install yt-dlp',
    },
    {
      ok: localWhisper,
      label: 'Local transcription',
      detail: localWhisper
        ? `Whisper runs on this machine (${status.mlx_whisper ? 'mlx-whisper' : 'faster-whisper'}).`
        : 'No local Whisper is installed yet.',
    },
    {
      ok: status.voikko,
      label: 'Voikko',
      detail: status.voikko
        ? 'Finds the dictionary form of Finnish words.'
        : 'Optional. Without it, word lookups and ending checks are less precise.',
    },
    {
      ok: status.anthropic_key,
      label: 'Anthropic API key',
      detail: status.anthropic_key
        ? `Explanations and glosses use ${status.claude_model}.`
        : 'Add ANTHROPIC_API_KEY to .env to get explanations and glosses.',
    },
    {
      ok: status.openai_key,
      label: 'OpenAI API key',
      detail: status.openai_key
        ? 'Hosted transcription with OpenAI is available.'
        : 'Optional. Only needed for hosted transcription with OpenAI.',
    },
    {
      ok: status.groq_key,
      label: 'Groq API key',
      detail: status.groq_key
        ? 'Hosted transcription with Groq is available.'
        : 'Optional. Only needed for hosted transcription with Groq.',
    },
  ]
}

function SystemStatusList() {
  const status = useSystemStatus()

  if (status.isPending) {
    return (
      <div className="grid gap-3">
        {Array.from({ length: 5 }, (_, index) => (
          <Skeleton key={index} className="h-11" />
        ))}
      </div>
    )
  }
  if (status.isError) {
    return (
      <ErrorState
        title="Could not check the system"
        error={status.error}
        onRetry={() => status.refetch()}
      />
    )
  }

  return (
    <ul className="divide-y">
      {statusRows(status.data).map((row) => (
        <StatusRow key={row.label} {...row} />
      ))}
    </ul>
  )
}

/** A labelled dropdown that saves its setting as soon as a value is picked. */
function SettingSelect<T extends string>({
  id,
  label,
  hint,
  value,
  options,
  onChange,
}: {
  id: string
  label: string
  hint?: string
  value: T
  options: { value: T; label: string; disabled?: boolean }[]
  onChange: (value: T) => void
}) {
  return (
    <div className="grid max-w-xs gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value} onValueChange={(next) => onChange(next as T)}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value} disabled={option.disabled}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {hint && <p className="text-muted-foreground text-xs leading-relaxed">{hint}</p>}
    </div>
  )
}

const SPEEDS = ['0.75', '0.85', '1', '1.15', '1.25']
const THRESHOLDS = ['0.7', '0.75', '0.8', '0.85', '0.9', '0.95', '1']
const TARGETS = ['50', '55', '60', '65', '70', '75', '80']
const WHISPER_MODELS = ['large-v3', 'large-v3-turbo', 'medium', 'small']

/** Saves one setting and reports the outcome. */
function useSaveSetting() {
  const updateSettings = useUpdateSettings()
  return (changes: Partial<Settings>) =>
    updateSettings.mutate(changes, {
      onSuccess: () => toast.success('Saved'),
      onError: (error) => toast.error(error.message),
    })
}

function PracticeSettings() {
  const settings = useSettings()
  const save = useSaveSetting()
  if (!settings.data) return <Skeleton className="h-40 max-w-xs" />
  const data = settings.data

  return (
    <div className="grid gap-6">
      <SettingSelect
        id="default-speed"
        label="Default playback speed"
        value={String(data.playback_speed)}
        options={SPEEDS.map((speed) => ({ value: speed, label: `${speed}×` }))}
        onChange={(value) => save({ playback_speed: Number(value) })}
      />
      <SettingSelect
        id="review-threshold"
        label="Accuracy needed to pass a dictation"
        hint="A sentence that scores below this goes into review."
        value={String(data.review_accuracy_threshold)}
        options={THRESHOLDS.map((value) => ({
          value,
          label: `${Math.round(Number(value) * 100)}%`,
        }))}
        onChange={(value) => save({ review_accuracy_threshold: Number(value) })}
      />
      <SettingSelect
        id="extensive-target"
        label="Target share of extensive listening"
        hint="The rest is intensive work in Kuuntele. A common recommendation is about two thirds extensive."
        value={String(data.extensive_target_pct)}
        options={TARGETS.map((value) => ({
          value,
          label: `${value}% extensive, ${100 - Number(value)}% intensive`,
        }))}
        onChange={(value) => save({ extensive_target_pct: Number(value) })}
      />
    </div>
  )
}

function TranscriptionSettings() {
  const settings = useSettings()
  const status = useSystemStatus()
  const save = useSaveSetting()
  if (!settings.data) return <Skeleton className="h-28 max-w-xs" />
  const data = settings.data
  const system = status.data
  const usesLocalModel = ['auto', 'mlx', 'faster_whisper'].includes(data.transcription_provider)

  return (
    <div className="grid gap-6">
      <SettingSelect<TranscriptionProvider>
        id="default-provider"
        label="Default transcription"
        hint="Used for new imports unless you choose another in the import dialog."
        value={data.transcription_provider}
        options={[
          { value: 'auto', label: 'Automatic (local Whisper)' },
          { value: 'mlx', label: 'This Mac (MLX)', disabled: system && !system.mlx_whisper },
          {
            value: 'faster_whisper',
            label: 'This machine (faster-whisper)',
            disabled: system && !system.faster_whisper,
          },
          { value: 'openai', label: 'OpenAI', disabled: system && !system.openai_key },
          { value: 'groq', label: 'Groq', disabled: system && !system.groq_key },
        ]}
        onChange={(value) => save({ transcription_provider: value })}
      />
      {usesLocalModel && (
        <SettingSelect
          id="whisper-model"
          label="Local Whisper model"
          hint="large-v3 is the most accurate. The others are faster; a model is downloaded the first time it is used."
          value={data.whisper_model}
          options={[...new Set([data.whisper_model, ...WHISPER_MODELS])].map((model) => ({
            value: model,
            label: model,
          }))}
          onChange={(value) => save({ whisper_model: value })}
        />
      )}
    </div>
  )
}

export function SettingsPage() {
  return (
    <>
      <PageHeader eyebrow="Asetukset" title="Settings" />
      <Section title="Appearance" description="Light for the day, deep navy for the evening.">
        <ThemePicker />
      </Section>
      <Section
        title="YKI test"
        description="The dashboard counts down to this date."
      >
        <TestDateField />
      </Section>
      <Section
        title="Practice"
        description="Defaults for listening, dictation and the balance of your listening time."
      >
        <PracticeSettings />
      </Section>
      <Section
        title="Transcription"
        description="How new clips are turned into text."
      >
        <TranscriptionSettings />
      </Section>
      <Section
        title="Export"
        description="Take your saved words and review sentences to Anki."
      >
        <Button asChild variant="outline">
          <a href="/api/export/anki" download>
            <Download />
            Export for Anki
          </a>
        </Button>
        <p className="text-muted-foreground mt-3 max-w-prose text-sm leading-relaxed">
          A zip file with two CSV files (vocabulary, and the sentences in review) and an audio
          snippet for each row. The README inside explains how to import it.
        </p>
      </Section>
      <Section
        title="System"
        description="The tools and keys Kuuntele relies on. Keys are only ever read on the server and never shown here."
      >
        <SystemStatusList />
      </Section>
    </>
  )
}
