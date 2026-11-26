import { motion } from 'motion/react'
import type { ReactNode } from 'react'

import { Skeleton } from '@/components/ui/skeleton'

import type { Explanation } from './api'

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h4 className="eyebrow mb-1.5 font-sans">{title}</h4>
      {children}
    </section>
  )
}

interface ExplanationPanelProps {
  /** Undefined while Claude is still answering. */
  explanation: Explanation | undefined
  /** Set when the request failed. */
  error: Error | null
}

/** Claude's explanation of a dictation result: written form, reductions, endings, meaning. */
export function ExplanationPanel({ explanation, error }: ExplanationPanelProps) {
  if (error) {
    return (
      <p className="bg-muted rounded-xl px-4 py-3 text-sm" role="alert">
        {error.message}
      </p>
    )
  }
  if (!explanation) {
    return (
      <div className="bg-muted grid gap-3 rounded-xl p-5" aria-busy="true" aria-label="Loading the explanation">
        <Skeleton className="bg-background/60 h-4 w-1/3" />
        <Skeleton className="bg-background/60 h-5 w-full" />
        <Skeleton className="bg-background/60 h-5 w-4/5" />
        <Skeleton className="bg-background/60 h-5 w-2/3" />
      </div>
    )
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
      className="bg-muted grid gap-5 rounded-xl p-5"
    >
      <Part title="In written Finnish">
        <p className="transcript text-base" lang="fi">
          {explanation.written_finnish}
        </p>
        <p className="text-muted-foreground mt-1 text-sm">{explanation.english}</p>
      </Part>

      {explanation.reductions.length > 0 && (
        <Part title="Spoken-language forms">
          <ul className="grid gap-2">
            {explanation.reductions.map((reduction, index) => (
              <li key={index} className="text-sm leading-relaxed">
                <span className="font-medium" lang="fi">
                  {reduction.spoken}
                </span>
                <span className="text-muted-foreground" aria-label="is written">
                  {' → '}
                </span>
                <span className="font-medium" lang="fi">
                  {reduction.written}
                </span>
                <span className="text-muted-foreground"> · {reduction.note}</span>
              </li>
            ))}
          </ul>
        </Part>
      )}

      {explanation.endings.length > 0 && (
        <Part title="The forms you missed">
          <ul className="grid gap-2">
            {explanation.endings.map((ending, index) => (
              <li key={index} className="text-sm leading-relaxed">
                <span className="font-medium" lang="fi">
                  {ending.word}
                </span>
                <span className="text-muted-foreground"> · </span>
                {ending.explanation}
              </li>
            ))}
          </ul>
        </Part>
      )}

      {explanation.listening_tip && (
        <Part title="What to listen for">
          <p className="text-sm leading-relaxed">{explanation.listening_tip}</p>
        </Part>
      )}
    </motion.div>
  )
}
