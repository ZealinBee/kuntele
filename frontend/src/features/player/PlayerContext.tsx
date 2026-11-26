import { createContext, useContext, useState, useSyncExternalStore, type ReactNode } from 'react'

import { AudioEngine, type PlayerState } from './engine'

const PlayerContext = createContext<AudioEngine | null>(null)

interface PlayerProviderProps {
  /** URL of the audio file. Leave out when the audio is chosen later with `player.load()`. */
  src?: string
  children: ReactNode
}

/**
 * Owns the audio for everything inside it. Give it a `key` (for example the
 * clip id) so that a different clip gets a fresh player.
 */
export function PlayerProvider({ src, children }: PlayerProviderProps) {
  const [engine] = useState(() => new AudioEngine())
  return (
    <PlayerContext.Provider value={engine}>
      <audio ref={engine.attach} src={src} preload="auto" className="hidden" />
      {children}
    </PlayerContext.Provider>
  )
}

/** The engine itself, for calling controls: `player.toggle()`, `player.seek(12)`. */
export function usePlayer(): AudioEngine {
  const engine = useContext(PlayerContext)
  if (!engine) throw new Error('usePlayer must be used inside <PlayerProvider>')
  return engine
}

/**
 * Read one value from the player's state. The component re-renders only when
 * that value changes, which matters because the time changes 60 times a second.
 *
 * The selector must return a primitive (number, string, boolean) or a stable
 * object, e.g. `usePlayerState((state) => state.playing)`.
 */
export function usePlayerState<T>(selector: (state: PlayerState) => T): T {
  const engine = usePlayer()
  return useSyncExternalStore(engine.subscribe, () => selector(engine.getState()))
}
