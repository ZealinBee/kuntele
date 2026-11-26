import { useEffect, type ReactNode } from 'react'

interface PageHeaderProps {
  /** Small label above the title; the Finnish name of the page. */
  eyebrow: string
  title: string
  description?: ReactNode
  /** Buttons shown on the right. */
  actions?: ReactNode
}

export function PageHeader({ eyebrow, title, description, actions }: PageHeaderProps) {
  // The browser tab names the page, which also helps screen readers and history.
  useEffect(() => {
    document.title = `${title} · Kuuntele`
  }, [title])

  return (
    <header className="mb-10 flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
      <div className="min-w-0">
        <p className="eyebrow mb-2" lang="fi">
          {eyebrow}
        </p>
        <h1 className="text-4xl leading-tight">{title}</h1>
        {description && (
          <p className="text-muted-foreground mt-2 max-w-prose text-[15px] leading-relaxed">
            {description}
          </p>
        )}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  )
}
