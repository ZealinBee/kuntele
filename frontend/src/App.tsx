import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MotionConfig } from 'motion/react'
import { createBrowserRouter, RouterProvider } from 'react-router'

import { AppShell } from '@/components/layout/AppShell'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ApiError } from '@/lib/api'
import { ThemeProvider } from '@/lib/theme'
import { NotFoundPage } from '@/routes/NotFoundPage'
import { ClipPage } from '@/routes/ClipPage'
import { CyclePage } from '@/routes/CyclePage'
import { DashboardPage } from '@/routes/DashboardPage'
import { DictationPage } from '@/routes/DictationPage'
import { ErrorPage } from '@/routes/ErrorPage'
import { LibraryPage } from '@/routes/LibraryPage'
import { ListeningLogPage } from '@/routes/PlaceholderPages'
import { ReviewPage } from '@/routes/ReviewPage'
import { SettingsPage } from '@/routes/SettingsPage'
import { VocabularyPage } from '@/routes/VocabularyPage'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      // Retrying a 4xx never helps; retry network and server errors once.
      retry: (failureCount, error) =>
        failureCount < 1 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
    },
  },
})

const router = createBrowserRouter([
  {
    element: <AppShell />,
    errorElement: <ErrorPage />,
    children: [
      { path: '/', element: <DashboardPage /> },
      { path: '/library', element: <LibraryPage /> },
      { path: '/library/:clipId', element: <ClipPage /> },
      { path: '/library/:clipId/dictate', element: <DictationPage /> },
      { path: '/library/:clipId/cycle', element: <CyclePage /> },
      { path: '/review', element: <ReviewPage /> },
      { path: '/listening', element: <ListeningLogPage /> },
      { path: '/vocabulary', element: <VocabularyPage /> },
      { path: '/settings', element: <SettingsPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
])

export default function App() {
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        {/* "user" makes every motion animation respect prefers-reduced-motion. */}
        <MotionConfig reducedMotion="user">
          <TooltipProvider delayDuration={300}>
            <RouterProvider router={router} />
            <Toaster position="bottom-right" />
          </TooltipProvider>
        </MotionConfig>
      </QueryClientProvider>
    </ThemeProvider>
  )
}
