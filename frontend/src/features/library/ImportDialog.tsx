import { FileAudio, Link2, Upload, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'

import { SegmentedControl } from '@/components/SegmentedControl'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useSystemStatus, type TranscriptionProvider } from '@/features/settings/api'
import { parseTags } from '@/lib/format'
import { cn } from '@/lib/utils'

import { useImportUrl, useUploadClip } from './api'

type Mode = 'file' | 'link'

/** "default" means: use whatever is set in Settings. */
type ProviderChoice = TranscriptionProvider | 'default'

interface ImportDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** A file dropped onto the library page, to start with. */
  initialFile?: File | null
}

export function ImportDialog({ open, onOpenChange, initialFile }: ImportDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-serif text-2xl font-medium">Import a clip</DialogTitle>
          <DialogDescription>
            Kuuntele extracts the audio, transcribes it and splits it into sentences.
          </DialogDescription>
        </DialogHeader>
        {/* The form only exists while the dialog is open, so it starts fresh every time. */}
        <ImportForm initialFile={initialFile ?? null} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

function ImportForm({ initialFile, onDone }: { initialFile: File | null; onDone: () => void }) {
  const [mode, setMode] = useState<Mode>('file')
  const [file, setFile] = useState<File | null>(initialFile)
  const [url, setUrl] = useState('')
  const [title, setTitle] = useState('')
  const [tags, setTags] = useState('')
  const [provider, setProvider] = useState<ProviderChoice>('default')
  const [dragging, setDragging] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  const status = useSystemStatus()
  const upload = useUploadClip()
  const importUrl = useImportUrl()
  const busy = upload.isPending || importUrl.isPending

  const canSubmit = !busy && (mode === 'file' ? file !== null : url.trim() !== '')

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!canSubmit) return
    const common = {
      title: title.trim() || undefined,
      provider: provider === 'default' ? undefined : provider,
      tags: parseTags(tags),
    }
    const callbacks = {
      onSuccess: () => {
        toast.success('Import started')
        onDone()
      },
      onError: (error: Error) => toast.error(error.message),
    }
    if (mode === 'file' && file) upload.mutate({ file, ...common }, callbacks)
    else importUrl.mutate({ url: url.trim(), ...common }, callbacks)
  }

  const onDrop = (event: React.DragEvent) => {
    event.preventDefault()
    setDragging(false)
    const dropped = event.dataTransfer.files[0]
    if (dropped) setFile(dropped)
  }

  return (
        <form onSubmit={submit} className="grid gap-5">
          <SegmentedControl
            label="Import from"
            value={mode}
            onChange={setMode}
            className="flex"
            options={[
              { value: 'file', label: 'File', icon: Upload },
              { value: 'link', label: 'Link', icon: Link2 },
            ]}
          />

          {mode === 'file' ? (
            <div>
              <input
                ref={fileInput}
                type="file"
                accept="audio/*,video/*,.mkv,.opus,.flac"
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
                onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              />
              {file ? (
                <div className="bg-muted flex items-center gap-3 rounded-xl p-4">
                  <FileAudio className="text-lake size-5 shrink-0" strokeWidth={1.5} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{file.name}</p>
                    <p className="text-muted-foreground text-xs">
                      {(file.size / 1024 / 1024).toFixed(1)} MB
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Remove file"
                    onClick={() => setFile(null)}
                  >
                    <X />
                  </Button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  onDragOver={(event) => {
                    event.preventDefault()
                    setDragging(true)
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={onDrop}
                  className={cn(
                    'flex w-full flex-col items-center gap-2 rounded-xl border border-dashed px-6 py-10 text-center transition-colors duration-200',
                    dragging ? 'border-lake bg-lake-soft/50' : 'border-input hover:bg-accent/50',
                  )}
                >
                  <Upload className="text-lake size-6" strokeWidth={1.5} />
                  <span className="text-sm font-medium">Drop a file here, or click to choose</span>
                  <span className="text-muted-foreground text-xs">
                    Audio or video: mp3, m4a, wav, mp4, mkv, webm and more
                  </span>
                </button>
              )}
            </div>
          ) : (
            <div className="grid gap-2">
              <Label htmlFor="import-url">Link</Label>
              <Input
                id="import-url"
                type="url"
                inputMode="url"
                autoFocus
                placeholder="https://areena.yle.fi/…"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
              />
              <p className="text-muted-foreground text-xs">
                Yle Areena, YouTube and most other sites. Some Areena programmes only play in
                Finland.
              </p>
            </div>
          )}

          <div className="grid gap-2">
            <Label htmlFor="import-title">
              Title <span className="text-muted-foreground font-normal">(optional)</span>
            </Label>
            <Input
              id="import-title"
              placeholder={mode === 'file' ? 'Defaults to the file name' : 'Defaults to the page title'}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="import-tags">
                Tags <span className="text-muted-foreground font-normal">(comma-separated)</span>
              </Label>
              <Input
                id="import-tags"
                placeholder="uutiset, puhekieli"
                value={tags}
                onChange={(event) => setTags(event.target.value)}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="import-provider">Transcribe with</Label>
              <Select value={provider} onValueChange={(value) => setProvider(value as ProviderChoice)}>
                <SelectTrigger id="import-provider" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="default">Default (from Settings)</SelectItem>
                  <SelectItem value="mlx" disabled={!status.data?.mlx_whisper}>
                    This Mac (MLX)
                  </SelectItem>
                  <SelectItem value="faster_whisper" disabled={!status.data?.faster_whisper}>
                    This machine (faster-whisper)
                  </SelectItem>
                  <SelectItem value="openai" disabled={!status.data?.openai_key}>
                    OpenAI
                  </SelectItem>
                  <SelectItem value="groq" disabled={!status.data?.groq_key}>
                    Groq
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onDone}>
              Cancel
            </Button>
            <Button type="submit" disabled={!canSubmit}>
              {busy ? 'Starting…' : 'Import'}
            </Button>
          </DialogFooter>
        </form>
  )
}
