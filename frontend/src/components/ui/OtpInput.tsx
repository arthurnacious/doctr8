import { useRef } from 'react'
import type { ChangeEvent, ClipboardEvent, KeyboardEvent } from 'react'

/** A single digit per box, auto-advancing, for a short numeric code. */
export function OtpInput({
  length = 6,
  value,
  onChange,
  label,
  autoFocus,
}: {
  length?: number
  value: string
  onChange: (value: string) => void
  label: string
  autoFocus?: boolean
}) {
  const refs = useRef<Array<HTMLInputElement | null>>([])
  const digits = Array.from({ length }, (_, i) => value[i] ?? '')

  const apply = (next: Array<string>, focusIndex: number) => {
    onChange(next.join(''))
    refs.current[Math.min(focusIndex, length - 1)]?.focus()
  }

  const handleChange = (i: number) => (e: ChangeEvent<HTMLInputElement>) => {
    const typed = e.target.value.replace(/\D/g, '')
    const next = digits.slice()
    if (!typed) {
      next[i] = ''
      apply(next, i)
      return
    }
    // A fast typist (or a paste into one box) can land more than one
    // digit at once: keep them in order and move focus past the last.
    let idx = i
    for (const d of typed) {
      if (idx >= length) break
      next[idx] = d
      idx++
    }
    apply(next, idx)
  }

  const handleKeyDown = (i: number) => (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[i] && i > 0) {
      const next = digits.slice()
      next[i - 1] = ''
      apply(next, i - 1)
    } else if (e.key === 'ArrowLeft' && i > 0) {
      e.preventDefault()
      refs.current[i - 1]?.focus()
    } else if (e.key === 'ArrowRight' && i < length - 1) {
      e.preventDefault()
      refs.current[i + 1]?.focus()
    }
  }

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '')
    if (!pasted) return
    e.preventDefault()
    apply(pasted.slice(0, length).split(''), pasted.length)
  }

  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium text-text">{label}</legend>
      <div role="group" aria-label={label} className="flex gap-2">
        {digits.map((d, i) => (
          <input
            key={i}
            ref={(el) => {
              refs.current[i] = el
            }}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete={i === 0 ? 'one-time-code' : 'off'}
            maxLength={1}
            autoFocus={autoFocus && i === 0}
            value={d}
            onChange={handleChange(i)}
            onKeyDown={handleKeyDown(i)}
            onPaste={handlePaste}
            onFocus={(e) => e.target.select()}
            aria-label={`Digit ${i + 1} of ${length}`}
            className={`focus-glow aspect-square w-full min-w-0 flex-1 rounded-xl border border-border bg-card text-center text-xl font-semibold tabular-nums text-text transition-all duration-150 hover:border-border-strong ${d ? '-translate-y-0.5 border-teal-soft/60' : ''}`}
          />
        ))}
      </div>
    </fieldset>
  )
}
