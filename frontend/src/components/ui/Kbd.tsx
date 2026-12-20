import { formatKeySteps } from '#/lib/shortcuts/keys'

/** A small key-badge hint, e.g. for "G then D" or "N then I". Power mode only. */
export function Kbd({ keys }: { keys: string }) {
  const steps = formatKeySteps(keys)
  return (
    <span className="inline-flex items-center gap-1" aria-hidden="true">
      {steps.map((step, i) => (
        <span key={i} className="inline-flex items-center gap-1">
          {i > 0 && <span className="text-subtle">then</span>}
          <kbd className="rounded border border-border-strong px-1.5 py-0.5 font-sans text-xs text-subtle">
            {step}
          </kbd>
        </span>
      ))}
    </span>
  )
}
