import { Keyboard, Monitor, Moon, Sun } from 'lucide-react'
import { useNavigate } from 'react-router'

import { ShortcutKeys } from '@/components/Kbd'
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command'
import { NAV_ITEMS } from '@/lib/navigation'
import { useTheme } from '@/lib/theme'

interface CommandPaletteProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onOpenShortcuts: () => void
}

export function CommandPalette({ open, onOpenChange, onOpenShortcuts }: CommandPaletteProps) {
  const navigate = useNavigate()
  const { setTheme } = useTheme()

  /** Close the palette, then do the thing. */
  const run = (action: () => void) => () => {
    onOpenChange(false)
    action()
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Command palette"
      description="Jump to a page or run a command"
      showCloseButton={false}
    >
      <CommandInput placeholder="Where to?" />
      <CommandList>
        <CommandEmpty>Nothing matches.</CommandEmpty>
        <CommandGroup heading="Go to">
          {NAV_ITEMS.map((item) => (
            <CommandItem
              key={item.path}
              // cmdk filters on `value`; including the Finnish name makes "kirjasto" work too.
              value={`${item.label} ${item.finnish}`}
              onSelect={run(() => navigate(item.path))}
            >
              <item.icon strokeWidth={1.75} />
              <span>{item.label}</span>
              <span className="text-muted-foreground text-xs" lang="fi">
                {item.finnish}
              </span>
              <ShortcutKeys keys={`g ${item.key}`} className="ml-auto" />
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Appearance">
          <CommandItem value="theme light" onSelect={run(() => setTheme('light'))}>
            <Sun strokeWidth={1.75} />
            Light theme
          </CommandItem>
          <CommandItem value="theme dark" onSelect={run(() => setTheme('dark'))}>
            <Moon strokeWidth={1.75} />
            Dark theme
          </CommandItem>
          <CommandItem value="theme system" onSelect={run(() => setTheme('system'))}>
            <Monitor strokeWidth={1.75} />
            Match system theme
          </CommandItem>
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Help">
          <CommandItem value="keyboard shortcuts help" onSelect={run(onOpenShortcuts)}>
            <Keyboard strokeWidth={1.75} />
            Keyboard shortcuts
            <ShortcutKeys keys="?" className="ml-auto" />
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  )
}
