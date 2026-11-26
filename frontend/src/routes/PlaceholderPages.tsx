/**
 * Pages whose features arrive in a later milestone. Each already has its
 * designed empty state, which is what it will show before there is any data.
 */

import { Headphones } from 'lucide-react'

import { EmptyState } from '@/components/EmptyState'
import { PageHeader } from '@/components/PageHeader'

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
