/**
 * "?" opens this: every shortcut available on the current screen right now,
 * grouped. Power mode only — it's reached through a power-mode-only shortcut.
 */
import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'

import { IconButton } from '../ui/Button'
import { Kbd } from '../ui/Kbd'
import { useShortcuts } from '#/lib/shortcuts/registry'
import {
  closeShortcutsOverlay,
  useShortcutsOverlayOpen,
} from '#/lib/shortcuts/overlay'

export function ShortcutsOverlay({ powerModeOn }: { powerModeOn: boolean }) {
  const open = useShortcutsOverlayOpen()
  const shortcuts = useShortcuts(powerModeOn)
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const previous = document.activeElement as HTMLElement | null
    closeRef.current?.focus()
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        closeShortcutsOverlay()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = ''
      document.removeEventListener('keydown', onKey)
      previous?.focus()
    }
  }, [open])

  if (!open) return null

  const groups: Array<string> = []
  for (const s of shortcuts) {
    if (!groups.includes(s.group)) groups.push(s.group)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[10vh]">
      <button
        type="button"
        aria-label="Close shortcuts"
        tabIndex={-1}
        onClick={closeShortcutsOverlay}
        className="dialog-backdrop absolute inset-0"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        className="dialog-panel relative flex max-h-[70vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-border-strong bg-panel"
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold text-text">
            Keyboard shortcuts
          </h2>
          <IconButton
            ref={closeRef}
            label="Close"
            onClick={closeShortcutsOverlay}
          >
            <X className="size-5" aria-hidden="true" />
          </IconButton>
        </div>
        <div className="flex-1 overflow-y-auto p-4">
          {groups.map((group) => (
            <div key={group} className="mb-4 last:mb-0">
              <p className="pb-1 text-xs font-semibold uppercase tracking-wide text-subtle">
                {group}
              </p>
              <ul className="flex flex-col gap-1">
                {shortcuts
                  .filter((s) => s.group === group)
                  .map((s) => (
                    <li
                      key={s.id}
                      className="flex min-h-8 items-center justify-between gap-3 text-sm text-text"
                    >
                      <span>{s.label}</span>
                      <Kbd keys={s.keys} />
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
