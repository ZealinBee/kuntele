/**
 * The hint ladder for dictation. Each rung gives away a little more:
 *
 *   1. how many words the sentence has
 *   2. the first letter of each word
 *   3. one whole word at a time
 */

export type HintLevel = 0 | 1 | 2 | 3

export interface HintState {
  level: HintLevel
  /** How many whole words have been revealed (only at level 3). */
  revealedWords: number
}

export const NO_HINTS: HintState = { level: 0, revealedWords: 0 }

const LETTER = /\p{L}|\p{N}/u

/** The words of a sentence, as shown to the learner (punctuation attached). */
export function hintWords(text: string): string[] {
  return text.split(/\s+/).filter((word) => LETTER.test(word))
}

/** Climb one rung. At the top, each further step reveals one more word. */
export function nextHint(state: HintState, wordCount: number): HintState {
  if (state.level < 3) {
    const level = (state.level + 1) as HintLevel
    return { level, revealedWords: level === 3 ? 1 : 0 }
  }
  return { level: 3, revealedWords: Math.min(state.revealedWords + 1, wordCount) }
}

export function canGiveMoreHints(state: HintState, wordCount: number): boolean {
  return state.level < 3 || state.revealedWords < wordCount
}

/** "Kauppaan," -> "K_______," : the first letter, blanks for the rest, punctuation kept. */
export function maskWord(word: string): string {
  let seenLetter = false
  return [...word]
    .map((char) => {
      if (!LETTER.test(char)) return char
      if (!seenLetter) {
        seenLetter = true
        return char
      }
      return '_'
    })
    .join('')
}

/** What to show for each word at the current hint state; null means "show nothing". */
export function hintDisplay(text: string, state: HintState): string[] | null {
  if (state.level < 2) return null
  return hintWords(text).map((word, index) =>
    index < state.revealedWords ? word : maskWord(word),
  )
}
