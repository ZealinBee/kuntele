import { cn } from '@/lib/utils'

/** The mark: a point of sound and two ripples spreading from it. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className={cn('size-7', className)} aria-hidden="true">
      <rect width="32" height="32" rx="8" className="fill-primary" />
      <circle cx="11" cy="16" r="2.2" className="fill-primary-foreground" />
      <path
        d="M15.5 10.5a8 8 0 0 1 0 11"
        className="stroke-primary-foreground"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M20 7a13 13 0 0 1 0 18"
        className="stroke-lake dark:stroke-[#1f6f6c]"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  )
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn('flex items-center gap-2.5', className)}>
      <LogoMark />
      <span className="font-serif text-[1.35rem] leading-none font-medium tracking-tight">
        Kuuntele
      </span>
    </span>
  )
}
