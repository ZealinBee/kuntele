import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Plays short stretches of clip audio outside a full player, for example the
 * sentence a vocabulary word came from. One snippet plays at a time.
 */
export function useSnippetPlayer() {
  const audio = useRef<HTMLAudioElement | null>(null)
  const stopAt = useRef(0)
  /** The key of the snippet playing now, or null. */
  const [playingKey, setPlayingKey] = useState<string | number | null>(null)

  useEffect(() => {
    const element = new Audio()
    audio.current = element
    const onTimeUpdate = () => {
      if (element.currentTime >= stopAt.current) element.pause()
    }
    const onStop = () => setPlayingKey(null)
    element.addEventListener('timeupdate', onTimeUpdate)
    element.addEventListener('pause', onStop)
    element.addEventListener('ended', onStop)
    return () => {
      element.pause()
      element.removeEventListener('timeupdate', onTimeUpdate)
      element.removeEventListener('pause', onStop)
      element.removeEventListener('ended', onStop)
    }
  }, [])

  /** Play `clipId` from `start` to `end` seconds. Calling it again for the same key stops it. */
  const toggle = useCallback(
    (key: string | number, clipId: number, start: number, end: number) => {
      const element = audio.current
      if (!element) return
      if (playingKey === key) {
        element.pause()
        return
      }
      const source = `/api/clips/${clipId}/audio`
      // Changing the source reloads the audio, so only do it for a different clip.
      if (!element.src.endsWith(source)) element.src = source
      stopAt.current = end + 0.1
      element.currentTime = Math.max(start - 0.05, 0)
      setPlayingKey(key)
      void element.play().catch(() => setPlayingKey(null))
    },
    [playingKey],
  )

  return { playingKey, toggle }
}
