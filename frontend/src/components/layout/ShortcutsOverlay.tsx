import { ShortcutKeys } from '@/components/Kbd'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useActiveShortcuts, type ShortcutInfo } from '@/lib/shortcuts'

interface ShortcutsOverlayProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

/** Groups in the order they were first registered, so page shortcuts follow the global ones. */
function groupShortcuts(shortcuts: ShortcutInfo[]): [string, ShortcutInfo[]][] {
  const groups = new Map<string, ShortcutInfo[]>()
  for (const shortcut of shortcuts) {
    const group = groups.get(shortcut.group) ?? []
    group.push(shortcut)
    groups.set(shortcut.group, group)
  }
  return [...groups.entries()]
}

/** Lists every shortcut that works on the current screen. Opened with `?`. */
export function ShortcutsOverlay({ open, onOpenChange }: ShortcutsOverlayProps) {
  const shortcuts = useActiveShortcuts()

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[80dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="font-serif text-2xl font-medium">Keyboard shortcuts</DialogTitle>
          <DialogDescription>Everything that works on this screen.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-x-10 gap-y-6 pt-2 sm:grid-cols-2">
          {groupShortcuts(shortcuts).map(([group, items]) => (
            <section key={group}>
              <h3 className="eyebrow mb-2 font-sans">{group}</h3>
              <dl className="divide-y">
                {items.map((shortcut) => (
                  <div key={shortcut.keys} className="flex items-center justify-between gap-4 py-2">
                    <dt className="text-sm">{shortcut.description}</dt>
                    <dd>
                      <ShortcutKeys keys={shortcut.keys} />
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
