/**
 * Pages whose features arrive in later milestones. Each already has its
 * designed empty state, which is what it will show before there is any data.
 */

import { Headphones, Repeat2 } from 'lucide-react'
import { Link } from 'react-router'

import { EmptyState } from '@/components/EmptyState'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'

export function ReviewPage() {
  return (
    <>
      <PageHeader
        eyebrow="Kertaus"
        title="Review"
        description="Sentences you found hard come back here, spaced out over time."
      />
      <EmptyState
        icon={Repeat2}
        title="Nothing to review yet"
        description="When a dictation falls below your accuracy threshold, the sentence is scheduled for review and shows up here on the day it is due."
        action={
          <Button asChild variant="outline">
            <Link to="/library">Go to the library</Link>
          </Button>
        }
      />
    </>
  )
}

export function ListeningLogPage() {
  return (
    <>
      <PageHeader
        eyebrow="Kuuntelu"
        title="Listening log"
        description="Easy, high-volume listening outside the app: podcasts, Yle, television."
      />
      <EmptyState
        icon={Headphones}
        title="No listening logged"
        description="Time a session or add minutes by hand. The dashboard compares this extensive listening with the intensive work you do here."
      />
    </>
  )
}
