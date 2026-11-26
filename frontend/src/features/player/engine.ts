/**
 * The audio engine: one <audio> element plus the things a listening trainer
 * needs on top of it: frame-accurate time, playing a single stretch (a
 * sentence) and stopping or looping at its end, and playback speed.
 *
 * It knows nothing about React or the waveform. Components read its state
 * through `usePlayerState` and the waveform attaches to `engine.audio`.
 */

export const PLAYBACK_SPEEDS = [0.75, 0.85, 1, 1.15, 1.25] as const

/** Playing "one sentence" starts slightly early and ends slightly late, so no syllable is clipped. */
const RANGE_LEAD_IN = 0.05
const RANGE_TAIL = 0.12

export interface PlayRange {
  start: number
  end: number
  loop: boolean
}

export interface PlayerState {
  /** Current position in seconds. Updated every animation frame while playing. */
  time: number
  duration: number
  playing: boolean
  rate: number
  /** The stretch being played on its own, if any. */
  range: PlayRange | null
  /**
   * When set, playback is confined to this part of the audio (an excerpt of a
   * long clip): it starts there, stops at its end, and seeking stays inside.
   */
  bounds: { start: number; end: number } | null
  /** False until the audio's length is known. */
  ready: boolean
  error: string | null
}

const INITIAL_STATE: PlayerState = {
  time: 0,
  duration: 0,
  playing: false,
  rate: 1,
  range: null,
  bounds: null,
  ready: false,
  error: null,
}

export class AudioEngine {
  audio: HTMLAudioElement | null = null
  private state: PlayerState = INITIAL_STATE
  private listeners = new Set<() => void>()
  private frame = 0
  private pendingRate = 1

  // --- Reading state ---------------------------------------------------------

  getState = (): PlayerState => this.state

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private update(changes: Partial<PlayerState>) {
    this.state = { ...this.state, ...changes }
    this.listeners.forEach((listener) => listener())
  }

  // --- Lifecycle -------------------------------------------------------------

  /**
   * Bind to the <audio> element. Used as a React ref callback:
   * `<audio ref={engine.attach} />`; the returned function unbinds.
   */
  attach = (audio: HTMLAudioElement | null): (() => void) | undefined => {
    if (!audio) return undefined
    this.audio = audio
    // The default rate is what the element falls back to when its source loads.
    audio.defaultPlaybackRate = this.pendingRate
    audio.playbackRate = this.pendingRate

    const handlers: Record<string, () => void> = {
      loadedmetadata: () => {
        this.update({ duration: audio.duration, ready: true, error: null })
        // An excerpt starts at its own beginning, not at the start of the file.
        const { bounds } = this.state
        if (bounds && audio.currentTime < bounds.start) audio.currentTime = bounds.start
      },
      durationchange: () => {
        if (Number.isFinite(audio.duration)) this.update({ duration: audio.duration })
      },
      play: () => {
        this.update({ playing: true })
        this.startTicking()
      },
      pause: () => {
        this.stopTicking()
        this.update({ playing: false, time: audio.currentTime })
      },
      ended: () => {
        this.stopTicking()
        this.update({ playing: false, time: audio.currentTime, range: null })
      },
      // Fired when anything moves the position, including a click on the waveform.
      seeking: () => this.onSeek(),
      ratechange: () => this.update({ rate: audio.playbackRate }),
      error: () => this.update({ error: 'The audio could not be loaded.', playing: false }),
    }
    for (const [event, handler] of Object.entries(handlers)) {
      audio.addEventListener(event, handler)
    }
    if (audio.readyState >= 1) handlers.loadedmetadata()

    return () => {
      this.stopTicking()
      audio.pause()
      for (const [event, handler] of Object.entries(handlers)) {
        audio.removeEventListener(event, handler)
      }
      this.audio = null
      this.state = INITIAL_STATE
    }
  }

  private startTicking() {
    cancelAnimationFrame(this.frame)
    this.frame = requestAnimationFrame(this.tick)
  }

  private stopTicking() {
    cancelAnimationFrame(this.frame)
  }

  /** Runs every frame during playback: publishes the time and enforces the range. */
  private tick = () => {
    const audio = this.audio
    if (!audio) return
    const { range, bounds } = this.state
    let time = audio.currentTime

    if (range && time >= range.end) {
      if (range.loop) {
        audio.currentTime = range.start
        time = range.start
      } else {
        audio.pause()
        this.update({ time: range.end, range: null })
        return
      }
    }
    // The end of the excerpt is the end of the audio as far as playback goes.
    if (bounds && !range && time >= bounds.end) {
      audio.pause()
      this.update({ time: bounds.end })
      return
    }
    this.update({ time })
    if (!audio.paused) this.frame = requestAnimationFrame(this.tick)
  }

  private onSeek() {
    const audio = this.audio
    if (!audio) return
    const time = audio.currentTime
    const { range, bounds } = this.state
    // A seek from outside (a click on the waveform) must stay inside the excerpt.
    if (bounds && (time < bounds.start - 0.05 || time > bounds.end + 0.05)) {
      audio.currentTime = Math.min(Math.max(time, bounds.start), bounds.end)
      return
    }
    // Seeking outside the stretch being played means "I want to listen elsewhere".
    const leftRange = range !== null && (time < range.start - 0.01 || time > range.end + 0.01)
    this.update(leftRange ? { time, range: null } : { time })
  }

  // --- Controls --------------------------------------------------------------

  /**
   * Switch to a different audio file. Does nothing if it is already loaded.
   * Used where consecutive sentences can come from different clips (review).
   */
  load(src: string) {
    const audio = this.audio
    if (!audio) return
    if (audio.src === new URL(src, window.location.href).href) return
    audio.src = src
    this.update({ time: 0, duration: 0, range: null, ready: false, error: null })
  }

  play() {
    const audio = this.audio
    if (!audio) return
    // Pressing play at the end of an excerpt starts it again from its beginning.
    const { bounds, range } = this.state
    if (bounds && !range && audio.currentTime >= bounds.end - 0.05) {
      audio.currentTime = bounds.start
    }
    void audio.play().catch(() => {
      // Browsers reject play() if it is interrupted by a pause; that is fine.
    })
  }

  /** Confine playback to part of the audio, or pass null to lift the limit. */
  setBounds(bounds: { start: number; end: number } | null) {
    this.update({ bounds })
    const audio = this.audio
    if (audio && bounds && (audio.currentTime < bounds.start || audio.currentTime > bounds.end)) {
      audio.currentTime = bounds.start
    }
  }

  pause() {
    this.audio?.pause()
  }

  toggle() {
    if (this.state.playing) this.pause()
    else this.play()
  }

  seek(time: number) {
    if (!this.audio) return
    const { bounds, duration } = this.state
    const from = bounds?.start ?? 0
    const to = bounds?.end ?? (duration || Number.MAX_VALUE)
    this.audio.currentTime = Math.min(Math.max(time, from), to)
  }

  /** Jump forward (positive) or back (negative) by a number of seconds. */
  skip(seconds: number) {
    if (this.audio) this.seek(this.audio.currentTime + seconds)
  }

  setRate(rate: number) {
    this.pendingRate = rate
    if (this.audio) {
      this.audio.defaultPlaybackRate = rate
      this.audio.playbackRate = rate
    }
    this.update({ rate })
  }

  /**
   * Play only the stretch from `start` to `end`, then stop (or repeat it).
   *
   * Normally a little audio is added on each side so no syllable is clipped.
   * Pass `exact` to hear precisely the stretch, which the transcript editor
   * needs for judging where a boundary falls.
   */
  playRange(start: number, end: number, options: { loop?: boolean; exact?: boolean } = {}) {
    if (!this.audio) return
    const leadIn = options.exact ? 0 : RANGE_LEAD_IN
    const tail = options.exact ? 0 : RANGE_TAIL
    const range: PlayRange = {
      start: Math.max(start - leadIn, 0),
      end: Math.min(end + tail, this.state.duration || end + tail),
      loop: options.loop ?? false,
    }
    // Set the range before seeking, so the seek is recognized as inside it.
    this.update({ range })
    this.audio.currentTime = range.start
    this.play()
  }

  setLoop(loop: boolean) {
    const { range } = this.state
    if (range) this.update({ range: { ...range, loop } })
  }

  /** Forget the range; playback carries on past its end. */
  clearRange() {
    this.update({ range: null })
  }
}
