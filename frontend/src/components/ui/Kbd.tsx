import { formatKeySteps } from '#/lib/shortcuts/keys'

interface KbdProps {
  keys: string
  /** 'on-accent' for placement on a solid accent-colored surface (e.g. a primary button). */
  tone?: 'muted' | 'on-accent'
}

/** A small key-badge hint, e.g. for "G then D" or "N then I". Power mode only. */
export function Kbd({ keys, tone = 'muted' }: KbdProps) {
  const steps = formatKeySteps(keys)
  const badgeClass =
    tone === 'on-accent'
      ? 'rounded border border-on-accent/40 bg-on-accent/10 px-1.5 py-0.5 font-sans text-xs text-on-accent'
      : 'rounded border border-border-strong px-1.5 py-0.5 font-sans text-xs text-subtle'
  const thenClass = tone === 'on-accent' ? 'text-on-accent/70' : 'text-subtle'
  return (
    <span className="inline-flex items-center gap-1" aria-hidden="true">
      {steps.map((step, i) => (
        <span key={i} className="inline-flex items-center gap-1">
          {i > 0 && <span className={thenClass}>then</span>}
          <kbd className={badgeClass}>{step}</kbd>
        </span>
      ))}
    </span>
  )
}
