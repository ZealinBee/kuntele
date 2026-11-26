import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { useLocation, useNavigate, useOutlet } from 'react-router'

import { CommandPalette } from '@/components/layout/CommandPalette'
import { ShortcutsOverlay } from '@/components/layout/ShortcutsOverlay'
import { Sidebar } from '@/components/layout/Sidebar'
import { NAV_ITEMS, type NavItem } from '@/lib/navigation'
import { useShortcut } from '@/lib/shortcuts'

/** Registers the "g then <key>" shortcut for one page. */
function GoToShortcut({ item }: { item: NavItem }) {
  const navigate = useNavigate()
  useShortcut(`g ${item.key}`, () => navigate(item.path), {
    description: `Go to ${item.label}`,
    group: 'Navigation',
  })
  return null
}

/** The frame around every page: sidebar, global shortcuts, and page transitions. */
export function AppShell() {
  const location = useLocation()
  const outlet = useOutlet()
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)

  useShortcut('mod+k', () => setPaletteOpen((open) => !open), {
    description: 'Open the command palette',
    allowInInput: true,
  })
  useShortcut('?', () => setShortcutsOpen(true), { description: 'Show keyboard shortcuts' })

  return (
    <div className="flex min-h-dvh">
      <a
        href="#main"
        className="bg-primary text-primary-foreground sr-only z-50 rounded-md px-3 py-2 text-sm focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>

      <Sidebar
        onOpenPalette={() => setPaletteOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      <main id="main" className="min-w-0 flex-1">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            // Animate between top-level sections only, not within one (e.g. /library/12).
            key={location.pathname.split('/')[1] ?? ''}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="mx-auto w-full max-w-6xl px-6 py-10 md:px-10 lg:py-14"
          >
            {outlet}
          </motion.div>
        </AnimatePresence>
      </main>

      {NAV_ITEMS.map((item) => (
        <GoToShortcut key={item.path} item={item} />
      ))}
      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />
      <ShortcutsOverlay open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
    </div>
  )
}
