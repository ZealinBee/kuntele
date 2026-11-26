import { Check, Minus, Monitor, Moon, Sun, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { toast } from 'sonner'

import { ErrorState } from '@/components/ErrorState'
import { PageHeader } from '@/components/PageHeader'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import {
  useSettings,
  useSystemStatus,
  useUpdateSettings,
  type SystemStatus,
} from '@/features/settings/api'
import { useTheme, type Theme } from '@/lib/theme'
import { cn } from '@/lib/utils'

const THEMES: { value: Theme; label: string; icon: LucideIcon }[] = [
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

  return (
    <div role="radiogroup" aria-label="Theme" className="bg-muted inline-flex gap-1 rounded-xl p-1">
      {THEMES.map(({ value, label, icon: Icon }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={theme === value}
          onClick={() => choose(value)}
          className={cn(
            'text-muted-foreground flex h-9 items-center gap-2 rounded-lg px-4 text-sm font-medium transition-colors duration-200',
            theme === value ? 'bg-card text-foreground shadow-soft' : 'hover:text-foreground',
          )}
        >
          <Icon className="size-4" strokeWidth={1.75} />
          {label}
        </button>
      ))}
    </div>
  )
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
        title="System"
        description="The tools and keys Kuuntele relies on. Keys are only ever read on the server and never shown here."
      >
        <SystemStatusList />
      </Section>
    </>
  )
}
