import type { Sentence } from '@/features/library/api'
import { useShortcut } from '@/lib/shortcuts'

import { PLAYBACK_SPEEDS } from './engine'
import { usePlayer } from './PlayerContext'
import { sentenceIndexAt } from './timing'

const GROUP = 'Player'

/** Going "back" within the first second of a sentence goes to the previous one instead. */
const RESTART_THRESHOLD = 1

interface PlayerControlsOptions {
  /**
   * Turn off the sentence keys (↑ ↓ r) when something else on the screen
   * uses them, such as the transcript editor.
   */
  sentenceKeys?: boolean
}

/**
 * The actions of the full player (play, skip, move between sentences, repeat,
 * speed) together with their keyboard shortcuts. Used wherever the waveform
 * player appears, so the keys are the same everywhere.
 */
export function usePlayerControls(sentences: Sentence[], options: PlayerControlsOptions = {}) {
  const { sentenceKeys = true } = options
  const player = usePlayer()

  /** Index of the sentence at the playhead; -1 before the first one. */
  const currentIndex = () => sentenceIndexAt(sentences, player.getState().time)
  const currentSentence = (): Sentence | undefined => sentences[Math.max(currentIndex(), 0)]

  /** Move to another sentence, keeping "repeat" on if it was on. */
  const goToSentence = (index: number) => {
    const sentence = sentences[Math.min(Math.max(index, 0), sentences.length - 1)]
    if (!sentence) return
    if (player.getState().range?.loop) {
      player.playRange(sentence.start_s, sentence.end_s, { loop: true })
    } else {
      player.clearRange()
      player.seek(sentence.start_s)
    }
  }

  const previousSentence = () => {
    const index = currentIndex()
    const current = sentences[index]
    const intoSentence = current ? player.getState().time - current.start_s : 0
    goToSentence(intoSentence > RESTART_THRESHOLD ? index : index - 1)
  }
  const nextSentence = () => goToSentence(currentIndex() + 1)

  const replaySentence = () => {
    const sentence = currentSentence()
    if (sentence) player.playRange(sentence.start_s, sentence.end_s)
  }

  const toggleLoop = () => {
    if (player.getState().range?.loop) return player.clearRange()
    const sentence = currentSentence()
    if (sentence) player.playRange(sentence.start_s, sentence.end_s, { loop: true })
  }

  const changeSpeed = (step: number) => {
    const index = PLAYBACK_SPEEDS.indexOf(
      player.getState().rate as (typeof PLAYBACK_SPEEDS)[number],
    )
    const next = PLAYBACK_SPEEDS[Math.min(Math.max(index + step, 0), PLAYBACK_SPEEDS.length - 1)]
    if (next) player.setRate(next)
  }

  useShortcut('space', () => player.toggle(), { description: 'Play or pause', group: GROUP })
  useShortcut('left', () => player.skip(-2), { description: 'Back 2 seconds', group: GROUP })
  useShortcut('right', () => player.skip(2), { description: 'Forward 2 seconds', group: GROUP })
  // Comma and full stop are plain keys on both Finnish and US keyboards.
  useShortcut(',', () => changeSpeed(-1), { description: 'Slower', group: GROUP })
  useShortcut('.', () => changeSpeed(1), { description: 'Faster', group: GROUP })
  useShortcut('l', toggleLoop, { description: 'Repeat the sentence', group: GROUP })
  useShortcut('up', previousSentence, {
    description: 'Previous sentence',
    group: GROUP,
    enabled: sentenceKeys,
  })
  useShortcut('down', nextSentence, {
    description: 'Next sentence',
    group: GROUP,
    enabled: sentenceKeys,
  })
  useShortcut('r', replaySentence, {
    description: 'Replay the sentence',
    group: GROUP,
    enabled: sentenceKeys,
  })

  return { currentIndex, currentSentence, previousSentence, nextSentence, toggleLoop }
}
