import type { Sentence } from '@/features/library/api'
import { usePlayerState } from '@/features/player/PlayerContext'
import { wordIndexAt } from '@/features/player/timing'
import { cn } from '@/lib/utils'

interface KaraokeTextProps {
  sentence: Sentence
  /** Only the sentence being played follows the audio word by word. */
  active: boolean
  /** Makes each word clickable (used by the Reveal step for lookups). */
  onWordClick?: (wordIndex: number) => void
}

/**
 * A sentence whose words light up as they are spoken. Words already spoken
 * stay at full strength and the current word is underlined, so progress is
 * visible from more than colour alone.
 */
export function KaraokeText({ sentence, active, onWordClick }: KaraokeTextProps) {
  // Inactive sentences skip the per-frame subscription by always reading -2.
  const current = usePlayerState((state) =>
    active ? wordIndexAt(sentence.words, state.time) : -2,
  )

  if (sentence.words.length === 0) return <>{sentence.text}</>

  return (
    <>
      {sentence.words.map((word, index) => {
        const className = cn(
          'rounded-[3px] transition-colors duration-150',
          active && index === current && 'bg-lake-soft text-lake-foreground underline decoration-lake decoration-2 underline-offset-4',
          active && index > current && 'text-muted-foreground',
        )
        return (
          <span key={index}>
            {onWordClick ? (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  onWordClick(index)
                }}
                className={cn(className, 'hover:bg-accent cursor-pointer')}
              >
                {word.text}
              </button>
            ) : (
              <span className={className}>{word.text}</span>
            )}{' '}
          </span>
        )
      })}
    </>
  )
}
