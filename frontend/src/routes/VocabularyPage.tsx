import { BookMarked, Download, Pause, Play, Search, SearchX, Trash2 } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useDeferredValue, useRef, useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'

import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import {
  useDeleteWord,
  useUpdateWord,
  useVocabulary,
  type VocabItem,
} from '@/features/vocabulary/api'
import { useSnippetPlayer } from '@/features/vocabulary/useSnippetPlayer'
import { useShortcut } from '@/lib/shortcuts'

/** The sentence a word came from, with the word itself emphasized. */
function Context({ item }: { item: VocabItem }) {
  const position = item.context_text.toLowerCase().indexOf(item.surface.toLowerCase())
  if (position < 0) return <>{item.context_text}</>
  const end = position + item.surface.length
  return (
    <>
      {item.context_text.slice(0, position)}
      <mark className="bg-lake-soft text-lake-foreground rounded-[3px] px-0.5">
        {item.context_text.slice(position, end)}
      </mark>
      {item.context_text.slice(end)}
    </>
  )
}

interface WordCardProps {
  item: VocabItem
  playing: boolean
  onTogglePlay: () => void
}

function WordCard({ item, playing, onTogglePlay }: WordCardProps) {
  const update = useUpdateWord()
  const remove = useDeleteWord()
  // The parent passes key={item.gloss}, so this starts over when the gloss changes.
  const [gloss, setGloss] = useState(item.gloss ?? '')
  const canPlay =
    item.clip_id !== null && item.context_start_s !== null && item.context_end_s !== null
  const onError = (error: Error) => toast.error(error.message)

  const saveGloss = () => {
    if (gloss.trim() !== (item.gloss ?? '')) {
      update.mutate({ id: item.id, gloss: gloss.trim() }, { onError })
    }
  }

  return (
    <article className="bg-card shadow-soft flex h-full flex-col rounded-2xl border p-5">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-2xl leading-tight break-words" lang="fi">
            {item.lemma ?? item.surface}
          </h3>
          {item.lemma && item.lemma !== item.surface.toLowerCase() && (
            <p className="text-muted-foreground mt-0.5 text-sm">
              seen as <span lang="fi">{item.surface}</span>
            </p>
          )}
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Remove ${item.lemma ?? item.surface} from the vocabulary`}
          disabled={remove.isPending}
          onClick={() => remove.mutate(item.id, { onError })}
          className="text-muted-foreground -mt-1 -mr-2"
        >
          <Trash2 />
        </Button>
      </header>

      <input
        aria-label="Meaning"
        placeholder="Add a meaning"
        value={gloss}
        onChange={(event) => setGloss(event.target.value)}
        onBlur={saveGloss}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
        }}
        className="hover:bg-accent/60 focus:bg-background -mx-2 mt-2 rounded-md bg-transparent px-2 py-1 text-[15px] font-medium outline-none focus:ring-2 focus:ring-(--ring)"
      />

      <div className="mt-4 flex flex-1 items-start gap-3 border-t pt-4">
        {canPlay && (
          <Button
            variant="outline"
            size="icon-sm"
            aria-label={playing ? 'Stop' : 'Play the sentence'}
            onClick={onTogglePlay}
            className="mt-0.5 shrink-0 rounded-full"
          >
            {playing ? <Pause className="fill-current" /> : <Play className="fill-current" />}
          </Button>
        )}
        <div className="min-w-0">
          <p className="text-sm leading-relaxed" lang="fi">
            <Context item={item} />
          </p>
          {item.clip_id !== null && item.clip_title && (
            <Link
              to={`/library/${item.clip_id}`}
              className="text-muted-foreground hover:text-foreground mt-1 inline-block truncate text-xs underline-offset-2 hover:underline"
            >
              {item.clip_title}
            </Link>
          )}
        </div>
      </div>
    </article>
  )
}

const gridClass = 'grid gap-5 sm:grid-cols-2 xl:grid-cols-3'

export function VocabularyPage() {
  const [search, setSearch] = useState('')
  const deferredSearch = useDeferredValue(search)
  const words = useVocabulary(deferredSearch)
  const snippets = useSnippetPlayer()
  const searchInput = useRef<HTMLInputElement>(null)
  const searching = deferredSearch.trim() !== ''

  useShortcut('/', () => searchInput.current?.focus(), {
    description: 'Search the vocabulary',
    group: 'Vocabulary',
  })

  return (
    <>
      <PageHeader
        eyebrow="Sanasto"
        title="Vocabulary"
        description="Words you saved from transcripts, each with the sentence it came from."
        actions={
          <Button asChild variant="outline">
            <a href="/api/export/anki" download>
              <Download />
              Export for Anki
            </a>
          </Button>
        }
      />

      {(searching || (words.data && words.data.length > 0)) && (
        <div className="relative mb-8 max-w-md">
          <Search
            className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
            strokeWidth={1.75}
          />
          <Input
            ref={searchInput}
            type="search"
            aria-label="Search the vocabulary"
            placeholder="Search words and meanings"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') event.currentTarget.blur()
            }}
            className="pl-9"
          />
        </div>
      )}

      {words.isPending ? (
        <div className={gridClass}>
          {Array.from({ length: 6 }, (_, index) => (
            <Skeleton key={index} className="h-44 rounded-2xl" />
          ))}
        </div>
      ) : words.isError ? (
        <ErrorState
          title="Could not load your vocabulary"
          error={words.error}
          onRetry={() => words.refetch()}
        />
      ) : words.data.length === 0 && searching ? (
        <EmptyState
          icon={SearchX}
          title="No words match"
          description="Nothing in your vocabulary fits this search."
          action={
            <Button variant="outline" onClick={() => setSearch('')}>
              Clear the search
            </Button>
          }
        />
      ) : words.data.length === 0 ? (
        <EmptyState
          icon={BookMarked}
          title="No saved words yet"
          description="Click any word in a transcript to see its dictionary form and a short gloss, then save it here."
          action={
            <Button asChild variant="outline">
              <Link to="/library">Go to the library</Link>
            </Button>
          }
        />
      ) : (
        <ul className={gridClass}>
          <AnimatePresence initial={false}>
            {words.data.map((item) => (
              <motion.li
                key={item.id}
                layout
                initial={{ opacity: 0, scale: 0.97 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.97 }}
                transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
              >
                <WordCard
                  key={item.gloss}
                  item={item}
                  playing={snippets.playingKey === item.id}
                  onTogglePlay={() => {
                    if (item.clip_id === null) return
                    snippets.toggle(
                      item.id,
                      item.clip_id,
                      item.context_start_s ?? 0,
                      item.context_end_s ?? 0,
                    )
                  }}
                />
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
    </>
  )
}
