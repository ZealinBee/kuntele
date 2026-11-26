/**
 * Choosing part of a clip to work on. A 45-minute broadcast is too much for
 * one listening cycle; an excerpt of a few minutes is the usual unit.
 */

interface TimedSentence {
  id: number
  start_s: number
  end_s: number
}

export interface Excerpt {
  start_s: number
  end_s: number
}

/** Lengths offered, in minutes. Only those shorter than the clip are shown. */
export const EXCERPT_MINUTES = [1, 2, 3, 5, 10]

/** A little audio before the first word and after the last, so nothing is clipped. */
const PADDING = 0.3

/**
 * Fit an excerpt to whole sentences.
 *
 * It begins with the sentence being spoken at `start` (or the next one, if
 * `start` falls in a pause) and takes as many whole sentences as fit in
 * `length` seconds, always at least one. `length` null means "to the end".
 */
export function snapExcerpt(
  sentences: TimedSentence[],
  start: number,
  length: number | null,
  duration: number,
): Excerpt {
  if (sentences.length === 0) {
    return { start_s: 0, end_s: duration }
  }
  let first = sentences.findIndex((sentence) => sentence.end_s > start)
  if (first === -1) first = sentences.length - 1

  let last = sentences.length - 1
  if (length !== null) {
    last = first
    while (
      last + 1 < sentences.length &&
      sentences[last + 1].end_s - sentences[first].start_s <= length
    ) {
      last += 1
    }
  }

  // Pad the edges, without reaching into the neighbouring sentences.
  const previousEnd = first > 0 ? sentences[first - 1].end_s : 0
  const nextStart = last + 1 < sentences.length ? sentences[last + 1].start_s : duration
  return {
    start_s: round(first === 0 ? 0 : Math.max(sentences[first].start_s - PADDING, previousEnd)),
    end_s: round(
      last === sentences.length - 1 ? duration : Math.min(sentences[last].end_s + PADDING, nextStart),
    ),
  }
}

/** The sentences that belong to an excerpt: those whose middle lies inside it. */
export function sentencesInExcerpt<T extends TimedSentence>(sentences: T[], excerpt: Excerpt): T[] {
  return sentences.filter((sentence) => {
    const middle = (sentence.start_s + sentence.end_s) / 2
    return middle >= excerpt.start_s && middle <= excerpt.end_s
  })
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000
}
