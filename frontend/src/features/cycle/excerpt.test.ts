import { describe, expect, it } from 'vitest'

import { sentencesInExcerpt, snapExcerpt } from './excerpt'

/** Ten sentences of 8 seconds each, with 2-second pauses: 0-8, 10-18, 20-28, ... */
const sentences = Array.from({ length: 10 }, (_, index) => ({
  id: index + 1,
  start_s: index * 10,
  end_s: index * 10 + 8,
}))
const DURATION = 100

describe('snapExcerpt', () => {
  it('takes as many whole sentences as fit in the length', () => {
    // 30 seconds from the start: sentences 1-3 end at 28; the fourth would end at 38.
    expect(snapExcerpt(sentences, 0, 30, DURATION)).toEqual({ start_s: 0, end_s: 28.3 })
  })

  it('starts with the sentence being spoken at the chosen time', () => {
    // 24 s is inside the third sentence (20-28).
    const excerpt = snapExcerpt(sentences, 24, 20, DURATION)
    expect(excerpt).toEqual({ start_s: 19.7, end_s: 38.3 })
    expect(sentencesInExcerpt(sentences, excerpt).map((s) => s.id)).toEqual([3, 4])
  })

  it('starts with the next sentence when the chosen time falls in a pause', () => {
    expect(snapExcerpt(sentences, 19, 10, DURATION).start_s).toBe(19.7)
  })

  it('always includes at least one sentence, even if it is longer than the length', () => {
    const excerpt = snapExcerpt(sentences, 40, 3, DURATION)
    expect(sentencesInExcerpt(sentences, excerpt).map((s) => s.id)).toEqual([5])
  })

  it('runs to the end of the clip when no length is given', () => {
    expect(snapExcerpt(sentences, 0, null, DURATION)).toEqual({ start_s: 0, end_s: DURATION })
    expect(snapExcerpt(sentences, 55, null, DURATION)).toEqual({ start_s: 49.7, end_s: DURATION })
  })

  it('ends at the end of the clip when the excerpt reaches the last sentence', () => {
    expect(snapExcerpt(sentences, 80, 60, DURATION)).toEqual({ start_s: 79.7, end_s: DURATION })
  })

  it('uses the last sentence when the chosen time is past all of them', () => {
    const excerpt = snapExcerpt(sentences, 99, 30, DURATION)
    expect(sentencesInExcerpt(sentences, excerpt).map((s) => s.id)).toEqual([10])
  })

  it('does not pad into a neighbouring sentence', () => {
    const tight = [
      { id: 1, start_s: 0, end_s: 5 },
      { id: 2, start_s: 5.1, end_s: 9 },
      { id: 3, start_s: 9.1, end_s: 14 },
    ]
    expect(snapExcerpt(tight, 6, 4, 14)).toEqual({ start_s: 5, end_s: 9.1 })
  })

  it('covers the whole clip when there are no sentences', () => {
    expect(snapExcerpt([], 10, 30, DURATION)).toEqual({ start_s: 0, end_s: DURATION })
  })
})

describe('sentencesInExcerpt', () => {
  it('keeps the sentences whose middle lies inside the excerpt', () => {
    const inside = sentencesInExcerpt(sentences, { start_s: 19.7, end_s: 48.3 })
    expect(inside.map((s) => s.id)).toEqual([3, 4, 5])
  })
})
