import { CloudOff } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface ErrorStateProps {
  /** What failed, in plain words: "Could not load your settings". */
  title: string
  error: unknown
  onRetry?: () => void
  className?: string
}

/** Shown in place of content when a request fails. */
export function ErrorState({ title, error, onRetry, className }: ErrorStateProps) {
  const message = error instanceof Error ? error.message : 'Something went wrong.'
  return (
    <div
      role="alert"
      className={cn(
        'bg-card flex items-start gap-4 rounded-xl border border-dashed p-5',
        className,
      )}
    >
      <div className="bg-muted text-destructive flex size-10 shrink-0 items-center justify-center rounded-full">
        <CloudOff className="size-5" strokeWidth={1.5} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="font-medium">{title}</p>
        <p className="text-muted-foreground mt-0.5 text-sm">{message}</p>
      </div>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  )
}
