import type { EquivalenceNote, ErrorCategory } from './api'

export interface CategoryInfo {
  label: string
  /** One line saying what went wrong, shown in the legend. */
  description: string
  /** CSS class that sets the category's colour and mark (see index.css). */
  className: string
  /** A sample to draw in the legend, showing the mark. */
  sample: string
}

/** In the order they are listed in legends and charts. */
export const CATEGORY_ORDER: ErrorCategory[] = [
  'missing_word',
  'extra_word',
  'wrong_ending',
  'vowel_length',
  'consonant_length',
  'umlaut',
  'number',
  'wrong_word',
]

export const CATEGORIES: Record<ErrorCategory, CategoryInfo> = {
  missing_word: {
    label: 'Missing word',
    description: 'A word in the audio that you did not write.',
    className: 'err-missing',
    sample: 'sana',
  },
  extra_word: {
    label: 'Extra word',
    description: 'A word you wrote that was not said.',
    className: 'err-extra',
    sample: 'sana',
  },
  wrong_ending: {
    label: 'Wrong ending',
    description: 'The right word with the wrong ending.',
    className: 'err-ending',
    sample: '-ssa',
  },
  vowel_length: {
    label: 'Vowel length',
    description: 'A short vowel for a long one, or the reverse (a / aa).',
    className: 'err-vowel',
    sample: 'aa',
  },
  consonant_length: {
    label: 'Consonant length',
    description: 'A single consonant for a double one, or the reverse (k / kk).',
    className: 'err-consonant',
    sample: 'kk',
  },
  umlaut: {
    label: 'ä / ö',
    description: 'a for ä, or o for ö, or the reverse.',
    className: 'err-umlaut',
    sample: 'ä',
  },
  number: {
    label: 'Number',
    description: 'A different number from the one said.',
    className: 'err-number',
    sample: '26',
  },
  wrong_word: {
    label: 'Wrong word',
    description: 'A different word altogether.',
    className: 'err-word',
    sample: 'sana',
  },
}

export const EQUIVALENCE_NOTES: Record<EquivalenceNote, string> = {
  spoken_or_written_form: 'Same word in spoken and written Finnish',
  number_written_differently: 'Same number, written differently',
  written_together_or_apart: 'Same words, written together or apart',
}

/** Each category's colour, for charts (the same colours as in the diff). */
export const CATEGORY_COLORS: Record<ErrorCategory, string> = {
  missing_word: 'var(--err-missing)',
  extra_word: 'var(--err-extra)',
  wrong_ending: 'var(--err-ending)',
  vowel_length: 'var(--err-vowel)',
  consonant_length: 'var(--err-consonant)',
  umlaut: 'var(--err-umlaut)',
  number: 'var(--err-number)',
  wrong_word: 'var(--err-word)',
}

/** One line of advice per category, for the dashboard's focus card. */
export const CATEGORY_TIPS: Record<ErrorCategory, string> = {
  missing_word:
    'Small unstressed words (on, se, ja, niin) vanish in fast speech. Replay at 0.85× and count the beats.',
  extra_word:
    'You are writing words that were not said. Trust the audio over what the sentence "should" say.',
  wrong_ending:
    'Endings carry the grammar. Listen to the last syllable of each word: -ssa or -sta, -lla or -lle?',
  vowel_length:
    'Long vowels last about twice as long. Tap the rhythm: tuli (short) against tuuli (long).',
  consonant_length:
    'A double consonant is a tiny pause before the sound. Listen for the stop in kukka against kuka.',
  umlaut:
    'ä and ö are front vowels: ä as in "cat", a as in "father". Minimal pairs help: sää and saa.',
  number:
    'Numbers go by fast. Practise them on their own: dates, prices and times from news clips.',
  wrong_word:
    'When a whole word is off, it is usually vocabulary. Save the word and meet it again in review.',
}
