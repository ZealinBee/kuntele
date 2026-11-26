import { Fragment } from 'react'

import { formatShortcut } from '@/lib/shortcuts'
import { cn } from '@/lib/utils'

/** A single key cap. */
export function Kbd({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        'border-border bg-card text-muted-foreground inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] border border-b-2 px-1 font-sans text-[11px] leading-none font-medium',
        className,
      )}
    >
      {children}
    </kbd>
  )
}

/** A whole shortcut, e.g. "g d" drawn as two key caps with "then" between them. */
export function ShortcutKeys({ keys, className }: { keys: string; className?: string }) {
  const steps = formatShortcut(keys)
  return (
    <span className={cn('inline-flex items-center gap-1', className)}>
      {steps.map((combo, stepIndex) => (
        <Fragment key={stepIndex}>
          {stepIndex > 0 && <span className="text-muted-foreground text-[11px]">then</span>}
          {combo.map((label, keyIndex) => (
            <Kbd key={keyIndex}>{label}</Kbd>
          ))}
        </Fragment>
      ))}
    </span>
  )
}
