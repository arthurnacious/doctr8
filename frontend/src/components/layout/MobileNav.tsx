import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'

import { IconButton } from '../ui/Button'
import type { ReactNode } from 'react'

/** A gentle overshoot on the way in, a quick ease on the way out. */
const SPRING_IN = '[transition-timing-function:cubic-bezier(0.34,1.56,0.64,1)]'
const EASE_OUT = '[transition-timing-function:cubic-bezier(0.4,0,1,1)]'

/**
 * The sidebar as a slide-over menu on small screens, sliding in with a
 * spring-like overshoot and sliding back out on close. Modal: Escape or
 * the backdrop closes it, and focus moves into it on open and back on
 * close.
 */
export function MobileNav({
  open,
  onClose,
  children,
}: {
  open: boolean
  onClose: () => void
  children: ReactNode
}) {
  const closeRef = useRef<HTMLButtonElement>(null)
  // Stays mounted a little past `open` turning false, so the close
  // transition has something to animate from.
  const [mounted, setMounted] = useState(open)
  const [entered, setEntered] = useState(false)

  useEffect(() => {
    if (open) {
      setMounted(true)
      return
    }
    setEntered(false)
    const timeout = setTimeout(() => setMounted(false), 300)
    return () => clearTimeout(timeout)
  }, [open])

  // Separate from the effect above: `entered` must flip only once the
  // closed position has actually been painted, or the browser has
  // nothing to transition from and the panel just appears open. One
  // requestAnimationFrame fires before that first paint; a second one,
  // nested inside it, is what actually waits for it.
  useEffect(() => {
    if (!mounted || !open) return
    let raf2 = 0
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setEntered(true))
    })
    return () => {
      cancelAnimationFrame(raf1)
      cancelAnimationFrame(raf2)
    }
  }, [mounted, open])

  useEffect(() => {
    if (!open) return
    const previous = document.activeElement as HTMLElement | null
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
      previous?.focus()
    }
  }, [open, onClose])

  if (!mounted) return null

  return (
    <div className="fixed inset-0 z-40 lg:hidden">
      <button
        type="button"
        aria-label="Close menu"
        tabIndex={-1}
        onClick={onClose}
        className={`absolute inset-0 bg-page/80 transition-opacity duration-300 ${entered ? 'opacity-100' : 'opacity-0'}`}
      />
      <div
        id="mobile-nav"
        role="dialog"
        aria-modal="true"
        aria-label="Navigation"
        className={`absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col border-r border-border bg-panel transition-transform duration-300 ${entered ? `translate-x-0 ${SPRING_IN}` : `-translate-x-full ${EASE_OUT}`}`}
      >
        <div className="absolute right-2 top-2">
          <IconButton ref={closeRef} label="Close menu" onClick={onClose}>
            <X className="size-5" aria-hidden="true" />
          </IconButton>
        </div>
        <div className="h-full pt-12">{children}</div>
      </div>
    </div>
  )
}
