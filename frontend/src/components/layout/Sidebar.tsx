import { Command, Keyboard, Monitor, Moon, Sun } from 'lucide-react'
import { NavLink } from 'react-router'

import { Kbd } from '@/components/Kbd'
import { Logo, LogoMark } from '@/components/Logo'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useReviewSummary } from '@/features/review/api'
import { NAV_ITEMS } from '@/lib/navigation'
import { useTheme, type Theme } from '@/lib/theme'
import { cn } from '@/lib/utils'

const NEXT_THEME: Record<Theme, Theme> = { system: 'light', light: 'dark', dark: 'system' }
const THEME_LABEL: Record<Theme, string> = { system: 'System', light: 'Light', dark: 'Dark' }
const THEME_ICON = { system: Monitor, light: Sun, dark: Moon }

/** The number of sentences due for review, shown next to "Review". */
function DueBadge() {
  const due = useReviewSummary().data?.due_count ?? 0
  if (due === 0) return null
  return (
    <span
      aria-label={`${due} due`}
      className="bg-lake text-background absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold tabular-nums lg:static lg:ml-auto lg:h-5 lg:min-w-5 lg:text-[11px]"
    >
      {due}
    </span>
  )
}

interface SidebarProps {
  onOpenPalette: () => void
  onOpenShortcuts: () => void
}

/**
 * Main navigation. A full sidebar on wide screens; an icon rail with tooltips
 * on tablets (below the `lg` breakpoint).
 */
export function Sidebar({ onOpenPalette, onOpenShortcuts }: SidebarProps) {
  const { theme, setTheme } = useTheme()
  const ThemeIcon = THEME_ICON[theme]

  return (
    <aside className="bg-sidebar sticky top-0 flex h-dvh w-[68px] shrink-0 flex-col border-r px-3 py-5 lg:w-60 lg:px-4">
      <NavLink to="/" className="mb-8 flex h-9 items-center rounded-md px-1.5" aria-label="Kuuntele home">
        <Logo className="hidden lg:flex" />
        <LogoMark className="lg:hidden" />
      </NavLink>

      <nav aria-label="Main" className="flex flex-1 flex-col gap-1">
        {NAV_ITEMS.map((item) => (
          <Tooltip key={item.path}>
            <TooltipTrigger asChild>
              {/* Active styling keys off aria-current, which NavLink sets on the current page. */}
              <NavLink
                to={item.path}
                end={item.path === '/'}
                className={cn(
                  'group text-muted-foreground relative flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors duration-200',
                  'hover:bg-accent hover:text-foreground',
                  'aria-[current=page]:bg-card aria-[current=page]:text-foreground aria-[current=page]:shadow-soft',
                )}
              >
                <item.icon
                  className="group-aria-[current=page]:text-lake size-[18px] shrink-0"
                  strokeWidth={1.75}
                />
                <span className="hidden lg:inline">{item.label}</span>
                {item.path === '/review' && <DueBadge />}
              </NavLink>
            </TooltipTrigger>
            {/* The label is already visible on wide screens, so only show the tooltip on the rail. */}
            <TooltipContent side="right" className="lg:hidden">
              {item.label}
            </TooltipContent>
          </Tooltip>
        ))}
      </nav>

      <div className="flex flex-col gap-1 border-t pt-3">
        <SidebarButton icon={Command} label="Commands" hint={<><Kbd>⌘</Kbd><Kbd>K</Kbd></>} onClick={onOpenPalette} />
        <SidebarButton icon={Keyboard} label="Shortcuts" hint={<Kbd>?</Kbd>} onClick={onOpenShortcuts} />
        <SidebarButton
          icon={ThemeIcon}
          label={`Theme: ${THEME_LABEL[theme]}`}
          onClick={() => setTheme(NEXT_THEME[theme])}
        />
      </div>
    </aside>
  )
}

interface SidebarButtonProps {
  icon: typeof Command
  label: string
  hint?: React.ReactNode
  onClick: () => void
}

function SidebarButton({ icon: Icon, label, hint, onClick }: SidebarButtonProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onClick}
          aria-label={label}
          className="text-muted-foreground hover:bg-accent hover:text-foreground flex h-9 items-center gap-3 rounded-lg px-3 text-[13px] transition-colors duration-200"
        >
          <Icon className="size-4 shrink-0" strokeWidth={1.75} />
          <span className="hidden flex-1 text-left lg:inline">{label}</span>
          {hint && <span className="hidden items-center gap-0.5 lg:flex">{hint}</span>}
        </button>
      </TooltipTrigger>
      <TooltipContent side="right" className="lg:hidden">
        {label}
      </TooltipContent>
    </Tooltip>
  )
}
