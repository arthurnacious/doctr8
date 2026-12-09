import { useState } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { History, ShieldCheck } from 'lucide-react'

import { AuthCard } from '#/components/layout/AuthCard'
import { AuthIllustration } from '#/components/layout/AuthIllustration'
import { Button } from '#/components/ui/Button'
import {
  Alert,
  Checkbox,
  PasswordField,
  TextField,
} from '#/components/ui/Field'
import { ApiError, errorMessage } from '#/lib/api/errors'
import { signIn } from '#/lib/auth/actions'
import { parseRedirectSearch, redirectIfSignedIn } from '#/lib/auth/guards'
import { destinationFor } from '#/lib/auth/navigation'
import type { ReactNode } from 'react'

export const Route = createFileRoute('/_auth/sign-in')({
  validateSearch: parseRedirectSearch,
  beforeLoad: ({ search }) => redirectIfSignedIn(search),
  head: () => ({ meta: [{ title: 'Sign in · doctr8' }] }),
  component: SignIn,
})

function SignIn() {
  const { redirect, expired } = Route.useSearch()
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    setBusy(true)
    setError(null)
    try {
      const step = await signIn({
        email: String(form.get('email') ?? '').trim(),
        password: String(form.get('password') ?? ''),
        remember: form.get('remember') === 'on',
      })
      await navigate({ ...destinationFor(step, redirect), replace: true })
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 401
          ? 'That email and password combination is incorrect.'
          : errorMessage(err),
      )
      setBusy(false)
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2 lg:items-stretch">
      <div className="hidden rounded-xl border border-border bg-panel p-8 lg:flex lg:flex-col">
        <h1 className="text-3xl font-semibold tracking-tight text-text">
          Patient files, medical aid claims and billing — sorted.
        </h1>
        <div className="flex flex-1 items-center justify-center py-6">
          <AuthIllustration />
        </div>
        <div className="flex flex-col gap-3">
          <FeatureChip
            icon={<ShieldCheck className="size-4" aria-hidden="true" />}
          >
            Role-based access for every team member
          </FeatureChip>
          <FeatureChip icon={<History className="size-4" aria-hidden="true" />}>
            A full audit trail — nothing is ever deleted
          </FeatureChip>
        </div>
      </div>

      <AuthCard>
        <h1 className="text-2xl font-semibold tracking-tight text-text">
          Sign in
        </h1>
        <p className="mt-1.5 text-sm text-muted">
          Welcome back. Sign in to your practice.
        </p>

        <form
          onSubmit={onSubmit}
          noValidate={false}
          className="mt-8 flex flex-col gap-5"
        >
          {expired && !error && (
            <Alert tone="info">Your session ended. Please sign in again.</Alert>
          )}
          {error && <Alert>{error}</Alert>}

          <TextField
            label="Email"
            name="email"
            type="email"
            autoComplete="username"
            required
            autoFocus
          />
          <PasswordField
            label="Password"
            name="password"
            autoComplete="current-password"
            required
          />
          <Checkbox
            label="Keep me signed in"
            name="remember"
            hint="Leave this off on shared computers."
          />
          <Button type="submit" busy={busy} fullWidth>
            {busy ? 'Signing in…' : 'Sign in'}
          </Button>
        </form>
      </AuthCard>
    </div>
  )
}

function FeatureChip({
  icon,
  children,
}: {
  icon: ReactNode
  children: ReactNode
}) {
  return (
    <div className="flex items-center gap-2.5 rounded-lg border border-border bg-card px-3 py-2.5 text-sm text-muted">
      <span className="text-accent">{icon}</span>
      {children}
    </div>
  )
}
