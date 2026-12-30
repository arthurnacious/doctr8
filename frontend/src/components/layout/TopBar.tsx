import { useEffect, useState } from 'react'
import { Menu, Search } from 'lucide-react'

import { IconButton } from '../ui/Button'
import { openCommandPalette, paletteShortcutLabel } from '#/lib/command-palette'
import { useSession } from '#/lib/auth/session'

export function TopBar({
  onOpenMenu,
  menuOpen,
}: {
  onOpenMenu: () => void
  menuOpen: boolean
}) {
  const session = useSession()
  // The label depends on the platform, which is only known in the browser.
  const [shortcut, setShortcut] = useState('Ctrl K')
  useEffect(() => setShortcut(paletteShortcutLabel()), [])

  const firstName =
    session.status === 'signed_in'
      ? (session.user.full_name.trim().split(/\s+/)[0] ??
        session.user.full_name)
      : null

  return (
    <header className="no-print sticky top-0 z-20 flex min-h-16 items-center gap-3 bg-page px-3 py-4 sm:px-6 lg:px-0">
      <IconButton
        label="Open menu"
        aria-expanded={menuOpen}
        aria-controls="mobile-nav"
        onClick={onOpenMenu}
        className="lg:hidden"
      >
        <Menu className="size-5" aria-hidden="true" />
      </IconButton>

      {firstName && (
        <h1 className="hidden text-2xl font-light tracking-tight text-text lg:block">
          Hello,{' '}
          <strong className="font-semibold text-navy-text">{firstName}!</strong>
        </h1>
      )}

      <div className="ml-auto flex items-center gap-2">
        <button
          type="button"
          onClick={openCommandPalette}
          aria-keyshortcuts="Control+K Meta+K"
          className="flex min-h-11 w-full max-w-md items-center gap-3 rounded-full border border-border bg-card px-4 text-left text-sm text-muted transition-colors hover:border-card-edge hover:bg-raised"
        >
          <Search className="size-4 shrink-0" aria-hidden="true" />
          <span className="flex-1">Search</span>
          <kbd className="rounded-full border border-card-edge px-1.5 py-0.5 font-sans text-xs text-subtle">
            {shortcut}
          </kbd>
        </button>
      </div>
    </header>
  )
}
