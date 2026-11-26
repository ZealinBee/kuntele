/**
 * The content of each step of the listening cycle. The surrounding frame
 * (stepper, player, moving between steps) is in CycleWorkspace.
 */

import { ArrowRight, Check, Flag, Keyboard } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'

import { Kbd } from '@/components/Kbd'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { DictationSession, itemsFromClip } from '@/features/dictation/DictationSession'
import type { ClipDetail } from '@/features/library/api'
import { TranscriptView } from '@/features/transcript/TranscriptView'
import { formatDuration } from '@/lib/format'
import { useShortcut } from '@/lib/shortcuts'
import { cn } from '@/lib/utils'

import type { CycleSession } from './api'

const GROUP = 'Listening cycle'

/** The instruction card shown under the player in each listening step. */
function StepCard({
  title,
  children,
  footer,
}: {
  title: string
  children: ReactNode
  footer: ReactNode
}) {
  return (
    <section className="bg-card shadow-soft rounded-2xl border p-6 md:p-8">
      <h2 className="text-2xl">{title}</h2>
      <div className="text-muted-foreground mt-2 max-w-prose text-[15px] leading-relaxed">
        {children}
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-3">{footer}</div>
    </section>
  )
}

function ContinueButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  useShortcut('enter', onClick, { description: 'Continue to the next step', group: GROUP })
  return (
    <Button onClick={onClick}>
      {children}
      <ArrowRight />
      <Kbd className="border-primary-foreground/25 text-primary-foreground/80 bg-transparent">↵</Kbd>
    </Button>
  )
}

// --- 1. Gist -----------------------------------------------------------------

interface GistStepProps {
  gist: string | null
  onContinue: (gist: string) => void
}

export function GistStep({ gist, onContinue }: GistStepProps) {
  const [draft, setDraft] = useState(gist ?? '')
  return (
    <StepCard
      title="Listen for the gist"
      footer={<ContinueButton onClick={() => onContinue(draft)}>Continue to detail</ContinueButton>}
    >
      <p>
        Play the whole clip once, without stopping. Do not try to catch every word: who is
        speaking, and what is it about?
      </p>
      <label className="text-foreground mt-5 block text-sm font-medium" htmlFor="gist">
        What was it about? <span className="text-muted-foreground font-normal">(optional)</span>
      </label>
      <Textarea
        id="gist"
        rows={2}
        placeholder="One line, in Finnish or English"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          // Enter alone makes a new line here; ⌘/Ctrl+Enter continues.
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) onContinue(draft)
        }}
        className="text-foreground mt-2 resize-none"
      />
    </StepCard>
  )
}

// --- 2. Detail ---------------------------------------------------------------

interface DetailStepProps {
  flaggedCount: number
  onFlagCurrent: () => void
  onContinue: () => void
}

export function DetailStep({ flaggedCount, onFlagCurrent, onContinue }: DetailStepProps) {
  return (
    <StepCard
      title="Listen for detail"
      footer={
        <>
          <ContinueButton onClick={onContinue}>Continue to the transcript</ContinueButton>
          <Button variant="outline" onClick={onFlagCurrent}>
            <Flag />
            Flag this sentence
            <Kbd>F</Kbd>
          </Button>
          <p className="text-foreground ml-auto text-sm" aria-live="polite">
            <span className="numeral text-warning mr-1.5 text-2xl">{flaggedCount}</span>
            {flaggedCount === 1 ? 'sentence flagged' : 'sentences flagged'}
          </p>
        </>
      }
    >
      <p>
        Play it again, still without text. Whenever a sentence slips past you, press{' '}
        <Kbd>F</Kbd> to flag it. Flagged sentences are tinted on the waveform, and they are the
        ones you will dictate later. Press <Kbd>F</Kbd> again to unflag.
      </p>
    </StepCard>
  )
}

// --- 3. Reveal ---------------------------------------------------------------

interface RevealStepProps {
  clip: ClipDetail
  session: CycleSession
  flaggedIds: ReadonlySet<number>
  onToggleFlag: (sentenceId: number) => void
  onContinue: () => void
}

export function RevealStep({ clip, session, flaggedIds, onToggleFlag, onContinue }: RevealStepProps) {
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_16rem]">
      <section>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl">Read along</h2>
            <p className="text-muted-foreground mt-1 max-w-prose text-[15px] leading-relaxed">
              Play the clip and follow the text. Click a word to look it up. Flag any other
              sentence you want to dictate.
            </p>
          </div>
          <ContinueButton onClick={onContinue}>Continue to dictation</ContinueButton>
        </div>
        <TranscriptView
          sentences={clip.sentences}
          flaggedIds={flaggedIds}
          onToggleFlag={onToggleFlag}
        />
      </section>
      <aside className="grid content-start gap-4">
        <GistCard gist={session.gist} />
        <div className="bg-muted rounded-2xl p-5">
          <p className="eyebrow mb-1">Flagged</p>
          <p className="text-sm">
            <span className="numeral text-warning mr-1.5 text-2xl">{flaggedIds.size}</span>
            of {clip.sentences.length} sentences
          </p>
        </div>
      </aside>
    </div>
  )
}

function GistCard({ gist }: { gist: string | null }) {
  return (
    <div className="bg-muted rounded-2xl p-5">
      <p className="eyebrow mb-2">Your gist</p>
      {gist ? (
        <p className="text-[15px] leading-relaxed italic">“{gist}”</p>
      ) : (
        <p className="text-muted-foreground text-sm">You did not write one this time.</p>
      )}
    </div>
  )
}

// --- 4. Dictate --------------------------------------------------------------

interface DictateStepProps {
  clip: ClipDetail
  session: CycleSession
  onDone: () => void
}

export function DictateStep({ clip, session, onDone }: DictateStepProps) {
  // The sentences chosen for this run; null until I pick "flagged" or "all".
  const [chosen, setChosen] = useState<number[] | null>(null)
  const all = clip.sentences.map((sentence) => sentence.id)
  const flagged = session.flagged_sentence_ids
  const alreadyDone = new Set(session.dictated_sentence_ids)
  const flaggedLeft = flagged.filter((id) => !alreadyDone.has(id))

  if (chosen !== null) {
    return (
      <DictationSession
        items={itemsFromClip(clip, chosen)}
        context="cycle"
        sessionId={session.id}
        onExit={onDone}
        exitLabel="Skip to the final listen"
        doneLabel="Continue to the final listen"
      />
    )
  }

  return (
    <StepCard
      title="Dictate the hard sentences"
      footer={
        <>
          {flaggedLeft.length > 0 && (
            <Button onClick={() => setChosen(flaggedLeft)}>
              <Keyboard />
              Dictate {flaggedLeft.length} flagged
            </Button>
          )}
          {flagged.length > 0 && flaggedLeft.length < flagged.length && (
            <Button variant="outline" onClick={() => setChosen(flagged)}>
              Dictate all {flagged.length} flagged again
            </Button>
          )}
          <Button
            variant={flaggedLeft.length > 0 ? 'outline' : 'default'}
            onClick={() => setChosen(all)}
          >
            Dictate all {all.length} sentences
          </Button>
          <Button variant="ghost" onClick={onDone}>
            Skip dictation
          </Button>
        </>
      }
    >
      {flagged.length === 0 ? (
        <p>
          You did not flag any sentence. You can dictate the whole clip, go back to flag some, or
          skip straight to the final listen.
        </p>
      ) : flaggedLeft.length === 0 ? (
        <p>You have already dictated every flagged sentence in this session.</p>
      ) : (
        <p>
          You will hear each flagged sentence on its own and write what you hear. Mistakes are
          shown by kind, and sentences below your accuracy threshold go into review.
        </p>
      )}
    </StepCard>
  )
}

// --- 5. Final ----------------------------------------------------------------

const RATINGS = [
  'Caught very little',
  'Got the topic',
  'Followed the main points',
  'Understood most of it',
  'Understood nearly everything',
]

/** Registers the number key for one rating. */
function RatingShortcut({ value, onSelect }: { value: number; onSelect: (value: number) => void }) {
  useShortcut(String(value), () => onSelect(value), {
    description: `Rate comprehension ${value}: ${RATINGS[value - 1].toLowerCase()}`,
    group: GROUP,
  })
  return null
}

interface FinalStepProps {
  onFinish: (rating: number) => void
  finishing: boolean
}

export function FinalStep({ onFinish, finishing }: FinalStepProps) {
  const [rating, setRating] = useState<number | null>(null)
  const finish = () => {
    if (rating !== null && !finishing) onFinish(rating)
  }

  useShortcut('enter', finish, { description: 'Finish the cycle', group: GROUP })

  return (
    <StepCard
      title="Listen one last time"
      footer={
        <Button onClick={finish} disabled={rating === null || finishing}>
          <Check />
          Finish
          <Kbd className="border-primary-foreground/25 text-primary-foreground/80 bg-transparent">↵</Kbd>
        </Button>
      }
    >
      <p>
        Play the whole clip once more, without text. It should sound clearer than the first time.
        Then say how much you understood.
      </p>
      {RATINGS.map((label, index) => (
        <RatingShortcut key={label} value={index + 1} onSelect={setRating} />
      ))}
      <div role="radiogroup" aria-label="How much did you understand?" className="mt-5 grid gap-2">
        {RATINGS.map((label, index) => {
          const value = index + 1
          const selected = rating === value
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => setRating(value)}
              className={cn(
                'text-foreground flex items-center gap-3 rounded-xl border px-4 py-2.5 text-left text-sm transition-colors duration-200',
                selected ? 'border-lake bg-lake-soft' : 'hover:bg-accent/60',
              )}
            >
              <Kbd>{value}</Kbd>
              <span className={cn(selected && 'font-medium')}>{label}</span>
              {selected && <Check className="text-lake ml-auto size-4" />}
            </button>
          )
        })}
      </div>
    </StepCard>
  )
}

// --- Done --------------------------------------------------------------------

interface CompleteViewProps {
  clip: ClipDetail
  session: CycleSession
}

export function CompleteView({ clip, session }: CompleteViewProps) {
  const rating = session.comprehension_rating
  return (
    <div className="grid grid-cols-1 gap-8">
      <div>
        <p className="eyebrow mb-2">Valmis</p>
        <h2 className="text-3xl">Cycle complete</h2>
      </div>

      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Comprehension" value={rating ? `${rating}/5` : '–'} note={rating ? RATINGS[rating - 1] : undefined} />
        <Stat
          label="Dictation accuracy"
          value={
            session.dictation_accuracy === null
              ? '–'
              : `${Math.round(session.dictation_accuracy * 100)}%`
          }
          note={`${session.dictated_sentence_ids.length} sentences dictated`}
        />
        <Stat label="Flagged as hard" value={String(session.flagged_sentence_ids.length)} note={`of ${clip.sentences.length} sentences`} />
        <Stat label="Time spent" value={formatDuration(session.active_seconds)} note="counted as intensive listening" />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_16rem]">
        <section>
          <h3 className="mb-3 text-xl">Transcript</h3>
          <ol className="grid gap-1.5">
            {clip.sentences.map((sentence) => (
              <li
                key={sentence.id}
                lang="fi"
                className={cn(
                  'transcript rounded-lg px-3 py-0.5',
                  session.flagged_sentence_ids.includes(sentence.id) &&
                    'shadow-[inset_3px_0_0_var(--warning)]',
                )}
              >
                {sentence.text}
              </li>
            ))}
          </ol>
        </section>
        <aside className="grid content-start gap-4">
          <GistCard gist={session.gist} />
          <p className="text-muted-foreground text-sm leading-relaxed">
            Compare your gist with the transcript: did you have the right idea after one listen?
          </p>
        </aside>
      </div>

      <div className="flex flex-wrap gap-3">
        <Button asChild>
          <Link to="/library">Back to the library</Link>
        </Button>
        <Button asChild variant="outline">
          <Link to={`/library/${clip.id}`}>Open the clip</Link>
        </Button>
      </div>
    </div>
  )
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="bg-card shadow-soft rounded-2xl border p-6">
      <p className="eyebrow mb-2">{label}</p>
      <p className="numeral text-4xl">{value}</p>
      {note && <p className="text-muted-foreground mt-2 text-sm">{note}</p>}
    </div>
  )
}
