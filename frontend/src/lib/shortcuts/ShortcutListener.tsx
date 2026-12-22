/**
 * Mounted once (in the app layout). Matches every keydown against whatever
 * is currently registered, including multi-step chords like "g d" — these
 * are two separate plain-letter presses, so they only build up outside
 * fields where letters mean something else.
 */
import { useEffect, useRef } from 'react'

import { isAllowedWhileTyping, isTypingTarget, matchesStep } from './keys'
import { listActiveShortcuts } from './registry'
import type { RegisteredShortcut } from './types'

/** How long a chord's presses may be spread apart. */
export const CHORD_TIMEOUT_MS = 1000

interface ChordPress {
  key: string
  time: number
}

/** Does `buffer`'s tail match every step of `steps`, each within the timeout of the last? */
export function chordMatches(
  buffer: ReadonlyArray<ChordPress>,
  steps: ReadonlyArray<{ key: string }>,
  now: number,
  timeoutMs: number = CHORD_TIMEOUT_MS,
): boolean {
  if (steps.length === 0 || buffer.length < steps.length) return false
  const tail = buffer.slice(buffer.length - steps.length)
  if (tail.some((press, i) => press.key !== steps[i].key)) return false
  for (let i = 1; i < tail.length; i++) {
    if (tail[i].time - tail[i - 1].time > timeoutMs) return false
  }
  return now - tail.at(-1)!.time <= timeoutMs
}

export function ShortcutListener({
  powerModeOn,
}: {
  powerModeOn: boolean
}) {
  const bufferRef = useRef<Array<ChordPress>>([])
  const powerModeRef = useRef(powerModeOn)
  powerModeRef.current = powerModeOn

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const typing = isTypingTarget(e.target)
      const active = listActiveShortcuts(powerModeRef.current)

      for (const entry of active) {
        if (entry.steps.length !== 1) continue
        // While typing, only the allow-list (palette, save, sign/submit) or
        // an explicit opt-in fires — everything else stays silent so it
        // never steals a native editing shortcut.
        if (
          typing &&
          !entry.allowInInputs &&
          !isAllowedWhileTyping(entry.steps[0])
        )
          continue
        if (matchesStep(entry.steps[0], e)) {
          e.preventDefault()
          bufferRef.current = []
          entry.run()
          return
        }
      }

      if (typing) return

      // Chords are plain, unmodified single-character presses only.
      if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) {
        bufferRef.current = []
        return
      }
      const now = Date.now()
      const buffer = [
        ...bufferRef.current,
        { key: e.key.toLowerCase(), time: now },
      ].slice(-8)
      bufferRef.current = buffer

      const chord = active.find(
        (entry): entry is RegisteredShortcut =>
          entry.steps.length > 1 &&
          chordMatches(buffer, entry.steps, now),
      )
      if (chord) {
        e.preventDefault()
        bufferRef.current = []
        chord.run()
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  return null
}
