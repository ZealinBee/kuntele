import { useEffect, useRef } from 'react'

import { usePlayer } from '@/features/player/PlayerContext'

/** With no key, pointer or playback for this long, I am considered away. */
const IDLE_AFTER_MS = 60_000
/** How often accumulated time is reported. */
const REPORT_EVERY_MS = 20_000
const TICK_MS = 1_000

/**
 * Measures time actively spent on the page and reports it in batches.
 *
 * A second counts as active when the tab is visible and either audio is
 * playing or there was a key press or pointer movement in the last minute.
 * `onReport` is called with whole seconds every 20 seconds and once more when
 * the component goes away.
 */
export function useActiveTime(onReport: (seconds: number) => void) {
  const player = usePlayer()
  const reportRef = useRef(onReport)
  useEffect(() => {
    reportRef.current = onReport
  })

  useEffect(() => {
    let lastActivity = Date.now()
    let unreported = 0

    const markActive = () => {
      lastActivity = Date.now()
    }
    const flush = () => {
      const seconds = Math.floor(unreported)
      if (seconds > 0) {
        unreported -= seconds
        reportRef.current(seconds)
      }
    }
    const tick = () => {
      const recentlyActive = Date.now() - lastActivity < IDLE_AFTER_MS
      const listening = player.getState().playing
      if (document.visibilityState === 'visible' && (recentlyActive || listening)) {
        unreported += TICK_MS / 1000
      }
    }

    const events = ['keydown', 'pointerdown', 'pointermove'] as const
    events.forEach((event) => window.addEventListener(event, markActive, { passive: true }))
    const ticker = window.setInterval(tick, TICK_MS)
    const reporter = window.setInterval(flush, REPORT_EVERY_MS)

    return () => {
      events.forEach((event) => window.removeEventListener(event, markActive))
      window.clearInterval(ticker)
      window.clearInterval(reporter)
      flush()
    }
  }, [player])
}
