import type { ReactNode } from 'react'

/** The bordered card every auth screen's content sits in. */
export function AuthCard({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-panel p-8">
      {children}
    </div>
  )
}
