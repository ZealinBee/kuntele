import { describe, expect, it } from 'vitest'

import { nudge, sentenceIndexAt, wordIndexAt } from './timing'

const sentences = [
  { start_s: 1, end_s: 2 },
  { start_s: 3, end_s: 5 },
  { start_s: 5.2, end_s: 8 },
]

describe('sentenceIndexAt', () => {
  it('is -1 before the first sentence', () => {
    expect(sentenceIndexAt(sentences, 0.5)).toBe(-1)
    expect(sentenceIndexAt([], 3)).toBe(-1)
  })

  it('finds the sentence being spoken', () => {
    expect(sentenceIndexAt(sentences, 1)).toBe(0)
    expect(sentenceIndexAt(sentences, 4.9)).toBe(1)
    expect(sentenceIndexAt(sentences, 7)).toBe(2)
  })

  it('keeps the previous sentence current during a pause', () => {
    expect(sentenceIndexAt(sentences, 2.5)).toBe(0)
    expect(sentenceIndexAt(sentences, 5.1)).toBe(1)
  })

  it('stays on the last sentence after the end', () => {
    expect(sentenceIndexAt(sentences, 99)).toBe(2)
  })
})

describe('wordIndexAt', () => {
  const words = [
    { start: 1.0, end: 1.3 },
    { start: 1.4, end: 1.8 },
    { start: 1.8, end: 2.0 },
  ]

  it('is -1 before the first word', () => {
    expect(wordIndexAt(words, 0.9)).toBe(-1)
  })

  it('finds the word being spoken', () => {
    expect(wordIndexAt(words, 1.1)).toBe(0)
    expect(wordIndexAt(words, 1.8)).toBe(2)
  })

  it('keeps the earlier word highlighted in a gap', () => {
    expect(wordIndexAt(words, 1.35)).toBe(0)
  })
})

describe('nudge', () => {
  const sentence = { start_s: 2, end_s: 3 }

  it('moves one boundary and leaves the other', () => {
    expect(nudge(sentence, 'start', -0.05, 10)).toEqual({ start_s: 1.95, end_s: 3 })
    expect(nudge(sentence, 'end', 0.1, 10)).toEqual({ start_s: 2, end_s: 3.1 })
  })

  it('does not leave the clip', () => {
    expect(nudge({ start_s: 0.02, end_s: 1 }, 'start', -0.05, 10).start_s).toBe(0)
    expect(nudge({ start_s: 9, end_s: 9.98 }, 'end', 0.05, 10).end_s).toBe(10)
  })

  it('keeps the sentence at least a tenth of a second long', () => {
    expect(nudge(sentence, 'start', 5, 10)).toEqual({ start_s: 2.9, end_s: 3 })
    expect(nudge(sentence, 'end', -5, 10)).toEqual({ start_s: 2, end_s: 2.1 })
  })
})
