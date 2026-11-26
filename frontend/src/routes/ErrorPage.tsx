import { TriangleAlert } from 'lucide-react'
import { useRouteError } from 'react-router'

import { EmptyState } from '@/components/EmptyState'
import { Button } from '@/components/ui/button'

/** Shown when a page crashes while rendering. */
export function ErrorPage() {
  const error = useRouteError()
  const message = error instanceof Error ? error.message : 'An unexpected error occurred.'

  return (
    <div className="flex min-h-dvh items-center justify-center">
      <EmptyState
        icon={TriangleAlert}
        title="Something went wrong"
        description={
          <>
            This page hit an error and could not be shown.
            <code className="bg-muted mt-3 block rounded-lg px-3 py-2 text-left text-xs break-words">
              {message}
            </code>
          </>
        }
        action={
          <>
            <Button onClick={() => window.location.reload()}>Reload</Button>
            <Button variant="outline" onClick={() => window.location.assign('/')}>
              Go to the dashboard
            </Button>
          </>
        }
      />
    </div>
  )
}
