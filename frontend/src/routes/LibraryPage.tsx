import { Library, Plus, Search, SearchX, Upload } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useDeferredValue, useRef, useState } from 'react'

import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { Kbd } from '@/components/Kbd'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useClips, useTags, type ClipFilters, type StudyStatus } from '@/features/library/api'
import { ClipCard, STUDY_STATUS_LABELS } from '@/features/library/ClipCard'
import { ImportDialog } from '@/features/library/ImportDialog'
import { useShortcut } from '@/lib/shortcuts'

/** Select needs a non-empty value for "no filter". */
const ANY = 'any'

const gridClass = 'grid gap-5 sm:grid-cols-2 xl:grid-cols-3'

export function LibraryPage() {
  const [search, setSearch] = useState('')
  const [tag, setTag] = useState(ANY)
  const [difficulty, setDifficulty] = useState(ANY)
  const [studyStatus, setStudyStatus] = useState(ANY)
  const [importOpen, setImportOpen] = useState(false)
  const [droppedFile, setDroppedFile] = useState<File | null>(null)
  const [draggingOver, setDraggingOver] = useState(false)
  const searchInput = useRef<HTMLInputElement>(null)

  // Search as you type, without sending a request for every keystroke's render.
  const deferredSearch = useDeferredValue(search)
  const filters: ClipFilters = {
    q: deferredSearch.trim() || undefined,
    tag: tag === ANY ? undefined : tag,
    difficulty: difficulty === ANY ? undefined : Number(difficulty),
    study_status: studyStatus === ANY ? undefined : (studyStatus as StudyStatus),
  }
  const filtering = Object.values(filters).some((value) => value !== undefined)

  const clips = useClips(filters)
  const tags = useTags()

  const openImport = (file: File | null = null) => {
    setDroppedFile(file)
    setImportOpen(true)
  }
  const clearFilters = () => {
    setSearch('')
    setTag(ANY)
    setDifficulty(ANY)
    setStudyStatus(ANY)
  }

  useShortcut('n', () => openImport(), { description: 'Import a clip', group: 'Library' })
  useShortcut('/', () => searchInput.current?.focus(), {
    description: 'Search the library',
    group: 'Library',
  })

  const isFileDrag = (event: React.DragEvent) => event.dataTransfer.types.includes('Files')

  return (
    <div
      // Dropping a file anywhere on the page starts an import.
      onDragOver={(event) => {
        if (!isFileDrag(event)) return
        event.preventDefault()
        setDraggingOver(true)
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDraggingOver(false)
      }}
      onDrop={(event) => {
        if (!isFileDrag(event)) return
        event.preventDefault()
        setDraggingOver(false)
        openImport(event.dataTransfer.files[0] ?? null)
      }}
      className="relative"
    >
      <PageHeader
        eyebrow="Kirjasto"
        title="Library"
        description="Every clip you are working on, with its transcript."
        actions={
          <Button onClick={() => openImport()}>
            <Plus />
            Import
            <Kbd className="border-primary-foreground/25 text-primary-foreground/80 ml-1 bg-transparent">
              N
            </Kbd>
          </Button>
        }
      />

      {(filtering || (clips.data && clips.data.length > 0)) && (
        <div className="mb-8 flex flex-wrap items-center gap-3">
          <div className="relative min-w-56 flex-1">
            <Search
              className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
              strokeWidth={1.75}
            />
            <Input
              ref={searchInput}
              type="search"
              aria-label="Search the library"
              placeholder="Search titles"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') event.currentTarget.blur()
              }}
              className="pl-9"
            />
          </div>

          <Select value={tag} onValueChange={setTag}>
            <SelectTrigger aria-label="Filter by tag" className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>All tags</SelectItem>
              {tags.data?.map((item) => (
                <SelectItem key={item.name} value={item.name}>
                  {item.name} ({item.count})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={difficulty} onValueChange={setDifficulty}>
            <SelectTrigger aria-label="Filter by difficulty" className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>Any difficulty</SelectItem>
              {[1, 2, 3, 4, 5].map((level) => (
                <SelectItem key={level} value={String(level)}>
                  Difficulty {level}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={studyStatus} onValueChange={setStudyStatus}>
            <SelectTrigger aria-label="Filter by status" className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>Any status</SelectItem>
              {Object.entries(STUDY_STATUS_LABELS).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {clips.isPending ? (
        <div className={gridClass}>
          {Array.from({ length: 6 }, (_, index) => (
            <Skeleton key={index} className="h-44 rounded-2xl" />
          ))}
        </div>
      ) : clips.isError ? (
        <ErrorState
          title="Could not load your library"
          error={clips.error}
          onRetry={() => clips.refetch()}
        />
      ) : clips.data.length === 0 && filtering ? (
        <EmptyState
          icon={SearchX}
          title="No clips match"
          description="Nothing in your library fits this search and these filters."
          action={
            <Button variant="outline" onClick={clearFilters}>
              Clear filters
            </Button>
          }
        />
      ) : clips.data.length === 0 ? (
        <EmptyState
          icon={Library}
          title="Your library is empty"
          description="Import a Finnish audio or video file, or paste a link from Yle Areena or YouTube. Kuuntele will transcribe it and split it into sentences."
          action={
            <Button onClick={() => openImport()}>
              <Plus />
              Import your first clip
            </Button>
          }
        />
      ) : (
        <ul className={gridClass}>
          <AnimatePresence initial={false}>
            {clips.data.map((clip) => (
              <motion.li
                key={clip.id}
                layout
                initial={{ opacity: 0, scale: 0.97 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.97 }}
                transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
              >
                <ClipCard clip={clip} />
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}

      {draggingOver && (
        <div className="border-lake bg-background/85 pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed backdrop-blur-sm">
          <Upload className="text-lake size-8" strokeWidth={1.5} />
          <p className="font-serif text-2xl">Drop to import</p>
        </div>
      )}

      <ImportDialog open={importOpen} onOpenChange={setImportOpen} initialFile={droppedFile} />
    </div>
  )
}
