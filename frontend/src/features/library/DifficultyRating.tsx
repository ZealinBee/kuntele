import { cn } from '@/lib/utils'

const LEVELS = [1, 2, 3, 4, 5]
const LEVEL_NAMES = ['', 'Very easy', 'Easy', 'Medium', 'Hard', 'Very hard']

/** Read-only difficulty: five small bars, the first `value` of them filled. */
export function DifficultyBars({ value, className }: { value: number | null; className?: string }) {
  if (value === null) return null
  return (
    <span
      role="img"
      aria-label={`Difficulty ${value} of 5: ${LEVEL_NAMES[value]}`}
      className={cn('inline-flex items-end gap-[3px]', className)}
    >
      {LEVELS.map((level) => (
        <span
          key={level}
          // Bars grow taller, so the level reads from shape as well as colour.
          style={{ height: 4 + level * 2 }}
          className={cn('w-[3px] rounded-full', level <= value ? 'bg-lake' : 'bg-birch/60')}
        />
      ))}
    </span>
  )
}

interface DifficultyRatingProps {
  value: number | null
  /** Called with null when the current rating is clicked again, to clear it. */
  onChange: (value: number | null) => void
}

/** Editable difficulty, 1 to 5. */
export function DifficultyRating({ value, onChange }: DifficultyRatingProps) {
  return (
    <div role="radiogroup" aria-label="Difficulty" className="inline-flex items-center gap-1">
      {LEVELS.map((level) => (
        <button
          key={level}
          type="button"
          role="radio"
          aria-checked={value === level}
          aria-label={`${level}: ${LEVEL_NAMES[level]}`}
          title={LEVEL_NAMES[level]}
          onClick={() => onChange(value === level ? null : level)}
          className={cn(
            'flex size-8 items-center justify-center rounded-lg border text-sm font-medium transition-colors duration-200',
            value !== null && level <= value
              ? 'border-lake bg-lake-soft text-lake-foreground'
              : 'text-muted-foreground hover:bg-accent hover:text-foreground',
          )}
        >
          {level}
        </button>
      ))}
      <span className="text-muted-foreground ml-2 text-sm">
        {value ? LEVEL_NAMES[value] : 'Not rated'}
      </span>
    </div>
  )
}
