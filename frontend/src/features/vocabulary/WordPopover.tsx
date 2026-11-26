import { BookmarkCheck, BookmarkPlus } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Skeleton } from '@/components/ui/skeleton'

import { useDeleteWord, useSaveWord, useWordLookup } from './api'

interface WordPopoverProps {
  sentenceId: number
  wordIndex: number
  /** The word as shown in the transcript; it becomes the popover's trigger. */
  children: ReactNode
  className?: string
}

/**
 * A word in a transcript that can be clicked for its dictionary form and a
 * short gloss, and saved to the vocabulary. The lookup only happens when the
 * popover is first opened.
 */
export function WordPopover({ sentenceId, wordIndex, children, className }: WordPopoverProps) {
  const [open, setOpen] = useState(false)
  const lookup = useWordLookup(sentenceId, wordIndex, open)
  const save = useSaveWord()
  const remove = useDeleteWord()
  const word = lookup.data
  const onError = (error: Error) => toast.error(error.message)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          // The sentence row plays audio when clicked; a word click should not.
          onClick={(event) => event.stopPropagation()}
          className={className}
        >
          {children}
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="w-80"
        align="start"
        onClick={(event) => event.stopPropagation()}
      >
        {lookup.isPending ? (
          <div className="grid gap-2">
            <Skeleton className="h-7 w-32" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        ) : lookup.isError ? (
          <p className="text-sm" role="alert">
            {lookup.error.message}
          </p>
        ) : word ? (
          <div className="grid gap-3">
            <div>
              <p className="font-serif text-2xl leading-tight" lang="fi">
                {word.lemma ?? word.word}
              </p>
              {word.lemma && word.lemma !== word.word.toLowerCase() && (
                <p className="text-muted-foreground mt-0.5 text-sm">
                  dictionary form of <span lang="fi">{word.word}</span>
                </p>
              )}
              {word.lemmas.length > 1 && (
                <p className="text-muted-foreground mt-0.5 text-xs">
                  could also be: <span lang="fi">{word.lemmas.join(', ')}</span>
                </p>
              )}
            </div>

            {word.gloss ? (
              <div>
                <p className="text-[15px] font-medium">{word.gloss}</p>
                {word.note && (
                  <p className="text-muted-foreground mt-1 text-sm leading-relaxed">{word.note}</p>
                )}
              </div>
            ) : (
              <p className="text-muted-foreground text-sm">
                {word.error ??
                  (word.ai_available
                    ? 'No gloss available.'
                    : 'Add an Anthropic API key in .env to see an English gloss here.')}
              </p>
            )}

            {word.saved_id !== null ? (
              <Button
                variant="outline"
                size="sm"
                disabled={remove.isPending}
                onClick={() => remove.mutate(word.saved_id!, { onError })}
              >
                <BookmarkCheck className="text-lake" />
                In your vocabulary (remove)
              </Button>
            ) : (
              <Button
                size="sm"
                disabled={save.isPending}
                onClick={() =>
                  save.mutate(
                    {
                      sentence_id: sentenceId,
                      word_index: wordIndex,
                      lemma: word.lemma,
                      gloss: word.gloss,
                    },
                    { onSuccess: () => toast.success('Saved to vocabulary'), onError },
                  )
                }
              >
                <BookmarkPlus />
                Save to vocabulary
              </Button>
            )}
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  )
}
