import {
  BookMarked,
  Headphones,
  LayoutDashboard,
  Library,
  Repeat2,
  Settings,
  type LucideIcon,
} from 'lucide-react'

export interface NavItem {
  path: string
  label: string
  /** The Finnish name, shown as a small label above page titles. */
  finnish: string
  icon: LucideIcon
  /** "Go to" shortcut: press g, then this key. */
  key: string
}

export const NAV_ITEMS: NavItem[] = [
  { path: '/', label: 'Dashboard', finnish: 'Tänään', icon: LayoutDashboard, key: 'd' },
  { path: '/library', label: 'Library', finnish: 'Kirjasto', icon: Library, key: 'l' },
  { path: '/review', label: 'Review', finnish: 'Kertaus', icon: Repeat2, key: 'r' },
  { path: '/listening', label: 'Listening log', finnish: 'Kuuntelu', icon: Headphones, key: 'e' },
  { path: '/vocabulary', label: 'Vocabulary', finnish: 'Sanasto', icon: BookMarked, key: 'v' },
  { path: '/settings', label: 'Settings', finnish: 'Asetukset', icon: Settings, key: 's' },
]
