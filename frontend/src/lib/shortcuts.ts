/**
 * Keyboard shortcuts.
 *
 * Components declare shortcuts with `useShortcut`. They are kept in one
 * registry so that a single key listener handles them all and the `?` overlay
 * can list exactly the shortcuts that are active on the current screen.
 *
 * Key syntax:
 *   "f"            a single key
 *   "mod+k"        ⌘K on macOS, Ctrl+K elsewhere
 *   "shift+left"   modifiers joined with "+"
 *   "alt+l"        Option+L on macOS (see `keyFromCode` for why this is special)
 *   "g d"          a sequence: press g, then d
 */

import { useEffect, useRef, useSyncExternalStore } from 'react'

export interface ShortcutInfo {
  keys: string
  description: string
  /** Heading the shortcut is listed under in the overlay. */
  group: string
}

interface RegisteredShortcut extends ShortcutInfo {
  id: number
  handler: (event: KeyboardEvent) => void
  allowInInput: boolean
  when: (event: KeyboardEvent) => boolean
}

export interface ShortcutOptions {
  description: string
  group?: string
  enabled?: boolean
  /** Fire even while the user is typing in a text field. */
  allowInInput?: boolean
  /**
   * An extra condition on the key press itself. When it returns false the key
   * keeps its normal meaning. Used for Tab, which should only be taken over
   * while one particular field has the focus.
   */
  when?: (event: KeyboardEvent) => boolean
}

const SEQUENCE_TIMEOUT_MS = 1000

const KEY_ALIASES: Record<string, string> = {
  ' ': 'space',
  arrowleft: 'left',
  arrowright: 'right',
  arrowup: 'up',
  arrowdown: 'down',
  escape: 'esc',
}

let nextId = 1
let registered: RegisteredShortcut[] = []
let snapshot: ShortcutInfo[] = []
const listeners = new Set<() => void>()

function publish() {
  // Later registrations override earlier ones with the same keys, so only the
  // winner is listed.
  const seen = new Set<string>()
  const list: ShortcutInfo[] = []
  for (const shortcut of [...registered].reverse()) {
    if (seen.has(shortcut.keys)) continue
    seen.add(shortcut.keys)
    list.unshift({
      keys: shortcut.keys,
      description: shortcut.description,
      group: shortcut.group,
    })
  }
  snapshot = list
  listeners.forEach((listener) => listener())
}

/**
 * The key's name from its physical position ("KeyL" -> "l", "Comma" -> ",").
 *
 * Needed for Option combinations on macOS: Option+L types "¬", so `event.key`
 * no longer says which key was pressed, but `event.code` still does.
 */
function keyFromCode(code: string): string | null {
  if (code.startsWith('Key')) return code.slice(3).toLowerCase()
  if (code.startsWith('Digit')) return code.slice(5)
  if (code === 'Comma') return ','
  if (code === 'Period') return '.'
  return null
}

/** Describe a key press in the same syntax shortcuts are declared in. */
export function comboFromEvent(event: KeyboardEvent): string | null {
  if (['Meta', 'Control', 'Shift', 'Alt'].includes(event.key)) return null
  const lower = event.key.toLowerCase()
  const key = (event.altKey ? keyFromCode(event.code) : null) ?? KEY_ALIASES[lower] ?? lower
  const parts: string[] = []
  if (event.metaKey || event.ctrlKey) parts.push('mod')
  if (event.altKey) parts.push('alt')
  // Shift is part of the combo for letters and named keys ("shift+left"), but
  // not for symbols, where it only selects the character ("?" already implies it).
  if (event.shiftKey && (key.length > 1 || /^[a-z]$/.test(key))) parts.push('shift')
  parts.push(key)
  return parts.join('+')
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  return target instanceof HTMLInputElement
    ? !['checkbox', 'radio', 'range', 'button', 'submit'].includes(target.type)
    : target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement
}

/** Buttons and links: Enter must keep activating them, whatever shortcuts exist. */
function isActivatable(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.closest('button, a[href], summary') !== null
}

function findShortcut(
  keys: string,
  typing: boolean,
  event: KeyboardEvent,
): RegisteredShortcut | undefined {
  for (let index = registered.length - 1; index >= 0; index -= 1) {
    const shortcut = registered[index]
    const allowed = !typing || shortcut.allowInInput
    if (shortcut.keys === keys && allowed && shortcut.when(event)) return shortcut
  }
  return undefined
}

let pendingPrefix = ''
let pendingTimer: number | undefined

function clearPending() {
  pendingPrefix = ''
  window.clearTimeout(pendingTimer)
}

function onKeyDown(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing) return
  const combo = comboFromEvent(event)
  if (!combo) return
  const typing = isTypingTarget(event.target)
  if (combo === 'enter' && isActivatable(event.target)) return

  if (pendingPrefix) {
    const sequence = `${pendingPrefix} ${combo}`
    clearPending()
    const match = findShortcut(sequence, typing, event)
    if (match) {
      event.preventDefault()
      match.handler(event)
      return
    }
  }

  const match = findShortcut(combo, typing, event)
  if (match) {
    event.preventDefault()
    match.handler(event)
    return
  }

  const startsSequence =
    !typing && registered.some((shortcut) => shortcut.keys.startsWith(`${combo} `))
  if (startsSequence) {
    pendingPrefix = combo
    pendingTimer = window.setTimeout(clearPending, SEQUENCE_TIMEOUT_MS)
  }
}

function ensureListener() {
  window.removeEventListener('keydown', onKeyDown)
  window.addEventListener('keydown', onKeyDown)
}

/** Register a keyboard shortcut for as long as the calling component is mounted. */
export function useShortcut(
  keys: string,
  handler: (event: KeyboardEvent) => void,
  options: ShortcutOptions,
) {
  const { description, group = 'General', enabled = true, allowInInput = false, when } = options
  // Keep the latest handler and condition without re-registering on every render.
  const handlerRef = useRef(handler)
  const whenRef = useRef(when)
  useEffect(() => {
    handlerRef.current = handler
    whenRef.current = when
  })

  useEffect(() => {
    if (!enabled) return
    ensureListener()
    const id = nextId++
    registered.push({
      id,
      keys,
      description,
      group,
      allowInInput,
      handler: (event) => handlerRef.current(event),
      when: (event) => whenRef.current?.(event) ?? true,
    })
    publish()
    return () => {
      registered = registered.filter((shortcut) => shortcut.id !== id)
      publish()
    }
  }, [keys, description, group, enabled, allowInInput])
}

/** The shortcuts that are active right now, for the `?` overlay. */
export function useActiveShortcuts(): ShortcutInfo[] {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => snapshot,
  )
}

const isMac = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform)

const KEY_LABELS: Record<string, string> = {
  mod: isMac ? '⌘' : 'Ctrl',
  shift: '⇧',
  alt: isMac ? '⌥' : 'Alt',
  space: 'Space',
  left: '←',
  right: '→',
  up: '↑',
  down: '↓',
  esc: 'Esc',
  tab: 'Tab',
  enter: '↵',
}

/**
 * Split a shortcut into the labels to draw as key caps.
 * "g d" -> [["G"], ["D"]]; "mod+k" -> [["⌘", "K"]]
 */
export function formatShortcut(keys: string): string[][] {
  return keys
    .split(' ')
    .map((combo) => combo.split('+').map((part) => KEY_LABELS[part] ?? part.toUpperCase()))
}
