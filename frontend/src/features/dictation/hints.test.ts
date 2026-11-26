import { describe, expect, it } from 'vitest'

import { canGiveMoreHints, hintDisplay, hintWords, maskWord, nextHint, NO_HINTS } from './hints'

const SENTENCE = 'Mä oon menossa kauppaan, eiks niin?'

describe('hintWords', () => {
  it('splits into words and ignores bare punctuation', () => {
    expect(hintWords('No – mä tuun.')).toEqual(['No', 'mä', 'tuun.'])
  })
})

describe('maskWord', () => {
  it('keeps the first letter and the punctuation', () => {
    expect(maskWord('Kauppaan,')).toBe('K_______,')
    expect(maskWord('“Moi!”')).toBe('“M__!”')
    expect(maskWord('ä')).toBe('ä')
  })

  it('handles digits and inner punctuation', () => {
    expect(maskWord('26.')).toBe('2_.')
    expect(maskWord('linja-auto')).toBe('l____-____')
  })
})

describe('the hint ladder', () => {
  it('climbs one rung at a time, then reveals word by word', () => {
    const one = nextHint(NO_HINTS, 6)
    const two = nextHint(one, 6)
    const three = nextHint(two, 6)
    const four = nextHint(three, 6)
    expect([one, two, three, four]).toEqual([
      { level: 1, revealedWords: 0 },
      { level: 2, revealedWords: 0 },
      { level: 3, revealedWords: 1 },
      { level: 3, revealedWords: 2 },
    ])
  })

  it('stops when every word is revealed', () => {
    const done = { level: 3, revealedWords: 6 } as const
    expect(nextHint(done, 6)).toEqual(done)
    expect(canGiveMoreHints(done, 6)).toBe(false)
    expect(canGiveMoreHints({ level: 3, revealedWords: 5 }, 6)).toBe(true)
    expect(canGiveMoreHints(NO_HINTS, 6)).toBe(true)
  })
})

describe('hintDisplay', () => {
  it('shows nothing until first letters are asked for', () => {
    expect(hintDisplay(SENTENCE, NO_HINTS)).toBeNull()
    expect(hintDisplay(SENTENCE, { level: 1, revealedWords: 0 })).toBeNull()
  })

  it('shows first letters at level 2', () => {
    expect(hintDisplay(SENTENCE, { level: 2, revealedWords: 0 })).toEqual([
      'M_',
      'o__',
      'm______',
      'k_______,',
      'e___',
      'n___?',
    ])
  })

  it('reveals whole words from the left at level 3', () => {
    expect(hintDisplay(SENTENCE, { level: 3, revealedWords: 2 })).toEqual([
      'Mä',
      'oon',
      'm______',
      'k_______,',
      'e___',
      'n___?',
    ])
  })
})
