import type { Sentence } from '@/features/library/api'
import { usePlayerState } from '@/features/player/PlayerContext'
import { wordIndexAt } from '@/features/player/timing'
import { WordPopover } from '@/features/vocabulary/WordPopover'
import { cn } from '@/lib/utils'

interface KaraokeTextProps {
  sentence: Sentence
  /** Only the sentence being played follows the audio word by word. */
  active: boolean
  /** Make each word clickable for its dictionary form and gloss. */
  lookup?: boolean
}

/**
 * A sentence whose words light up as they are spoken. Words already spoken
 * stay at full strength and the current word is underlined, so progress is
 * visible from more than colour alone.
 */
export function KaraokeText({ sentence, active, lookup = false }: KaraokeTextProps) {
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
          active &&
            index === current &&
            'bg-lake-soft text-lake-foreground decoration-lake underline decoration-2 underline-offset-4',
          active && index > current && 'text-muted-foreground',
        )
        return (
          <span key={index}>
            {lookup ? (
              <WordPopover
                sentenceId={sentence.id}
                wordIndex={index}
                className={cn(
                  className,
                  'hover:bg-lake-soft/70 data-[state=open]:bg-lake-soft cursor-pointer text-left',
                )}
              >
                {word.text}
              </WordPopover>
            ) : (
              <span className={className}>{word.text}</span>
            )}{' '}
          </span>
        )
      })}
    </>
  )
}
