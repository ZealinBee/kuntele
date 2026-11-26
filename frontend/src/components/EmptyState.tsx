import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

/** Concentric ripples behind the icon: sound spreading over a still lake. */
function Ripples() {
  return (
    <svg
      viewBox="0 0 240 240"
      fill="none"
      className="text-birch absolute inset-0 size-full"
      aria-hidden="true"
    >
      {[52, 78, 104].map((radius, index) => (
        <circle
          key={radius}
          cx="120"
          cy="120"
          r={radius}
          stroke="currentColor"
          strokeWidth="1"
          opacity={0.75 - index * 0.22}
        />
      ))}
    </svg>
  )
}

interface EmptyStateProps {
  icon: LucideIcon
  title: string
  description: ReactNode
  /** Usually one primary button. */
  action?: ReactNode
  className?: string
}

export function EmptyState({ icon: Icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div className={cn('flex flex-col items-center px-6 py-16 text-center', className)}>
      <div className="relative mb-2 flex size-56 items-center justify-center">
        <Ripples />
        <div className="bg-card shadow-soft text-lake relative flex size-16 items-center justify-center rounded-full border">
          <Icon className="size-6" strokeWidth={1.5} />
        </div>
      </div>
      <h2 className="text-2xl">{title}</h2>
      <p className="text-muted-foreground mt-2 max-w-md text-[15px] leading-relaxed">
        {description}
      </p>
      {action && <div className="mt-6 flex items-center gap-3">{action}</div>}
    </div>
  )
}
