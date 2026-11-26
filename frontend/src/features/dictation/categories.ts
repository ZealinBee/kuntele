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
