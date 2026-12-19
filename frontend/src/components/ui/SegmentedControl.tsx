/**
 * A row of mutually exclusive options (radio inputs under the hood) with a
 * highlight that slides to the selected one instead of just swapping which
 * button looks active.
 */
import { useLayoutEffect, useRef, useState } from 'react'

export interface SegmentedOption<T extends string> {
  value: T
  label: string
}

export function SegmentedControl<T extends string>({
  legend,
  name,
  options,
  value,
  onChange,
}: {
  legend: string
  name: string
  options: ReadonlyArray<SegmentedOption<T>>
  value: T
  onChange: (value: T) => void
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const refs = useRef<Partial<Record<T, HTMLLabelElement | null>>>({})
  const [pill, setPill] = useState<{ left: number; width: number } | null>(
    null,
  )

  // A freshly mounted element has no prior style to transition from, so the
  // pill only ever animates between positions, never slides in on mount.
  useLayoutEffect(() => {
    const el = refs.current[value]
    if (!el) return
    setPill({ left: el.offsetLeft, width: el.offsetWidth })
  }, [value, options])

  return (
    <fieldset className="min-w-0 max-w-full">
      <legend className="mb-1.5 text-sm font-medium text-text">
        {legend}
      </legend>
      <div
        ref={containerRef}
        className="relative inline-flex max-w-full overflow-x-auto rounded-lg border border-border bg-card p-0.5"
      >
        {pill && (
          <span
            aria-hidden="true"
            style={{ left: pill.left, width: pill.width }}
            className="absolute inset-y-0.5 rounded-md bg-raised transition-[left,width] duration-200 ease-out"
          />
        )}
        {options.map((o) => (
          <label
            key={o.value}
            ref={(el) => {
              refs.current[o.value] = el
            }}
            className="relative z-10 flex min-h-10 shrink-0 cursor-pointer items-center whitespace-nowrap rounded-md px-3 text-sm text-muted transition-colors has-[:checked]:text-text has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus"
          >
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={value === o.value}
              onChange={() => onChange(o.value)}
              className="sr-only"
            />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
