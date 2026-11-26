/** Pure helpers for finding what is being spoken at a given time. */

interface Timed {
  start: number
  end: number
}

interface TimedSentence {
  start_s: number
  end_s: number
}

/**
 * Index of the sentence at `time`. Between two sentences, the previous one
 * stays current (the pause still "belongs" to it). Before the first: -1.
 */
export function sentenceIndexAt(sentences: TimedSentence[], time: number): number {
  let low = 0
  let high = sentences.length - 1
  let found = -1
  // Binary search for the last sentence that starts at or before `time`.
  while (low <= high) {
    const middle = (low + high) >> 1
    if (sentences[middle].start_s <= time) {
      found = middle
      low = middle + 1
    } else {
      high = middle - 1
    }
  }
  return found
}

/**
 * Index of the word being spoken at `time`, for karaoke highlighting.
 * In the short gap between two words the earlier one stays highlighted.
 * Before the first word: -1.
 */
export function wordIndexAt(words: Timed[], time: number): number {
  let found = -1
  for (let index = 0; index < words.length; index += 1) {
    if (words[index].start <= time) found = index
    else break
  }
  return found
}

/** Move a boundary by `delta` seconds, keeping the sentence at least `minLength` long. */
export function nudge(
  sentence: TimedSentence,
  side: 'start' | 'end',
  delta: number,
  duration: number,
  minLength = 0.1,
): TimedSentence {
  if (side === 'start') {
    const start = Math.min(Math.max(sentence.start_s + delta, 0), sentence.end_s - minLength)
    return { start_s: round3(start), end_s: sentence.end_s }
  }
  const end = Math.max(Math.min(sentence.end_s + delta, duration), sentence.start_s + minLength)
  return { start_s: sentence.start_s, end_s: round3(end) }
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000
}
