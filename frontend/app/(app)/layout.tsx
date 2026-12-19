import { Sidebar } from '@/components/layout/sidebar'
import ProtectedRoute from '@/components/auth/protected-route'
import { ErrorBoundary } from '@/components/error-boundary/error-boundary'

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <ErrorBoundary>
      <ProtectedRoute>
        <div className="flex h-screen overflow-hidden bg-background">
          <Sidebar />
          <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
            <main className="flex-1 overflow-x-hidden overflow-y-auto">{children}</main>
          </div>
        </div>
      </ProtectedRoute>
    </ErrorBoundary>
  )
}
