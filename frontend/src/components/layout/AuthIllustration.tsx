/**
 * A flat, abstract illustration for the sign-in panel: a patient record, a
 * file and an account ledger, loosely stacked. No gradients or glows — same
 * flat palette as the rest of the app, with the one accent used sparingly.
 */
export function AuthIllustration() {
  return (
    <svg
      viewBox="0 0 320 220"
      className="w-full max-w-[280px]"
      role="img"
      aria-label=""
      aria-hidden="true"
    >
      {/* Back sheet: the file */}
      <g transform="rotate(-8 90 110)">
        <rect
          x="30"
          y="50"
          width="160"
          height="130"
          rx="14"
          fill="var(--color-raised)"
        />
      </g>

      {/* Middle sheet: the account ledger */}
      <g transform="rotate(6 190 110)">
        <rect
          x="130"
          y="40"
          width="150"
          height="130"
          rx="14"
          fill="var(--color-card)"
          stroke="var(--color-border)"
          strokeWidth="2"
        />
        <rect x="152" y="68" width="106" height="10" rx="5" fill="var(--color-border-strong)" />
        <rect x="152" y="90" width="80" height="8" rx="4" fill="var(--color-border)" />
        <rect x="152" y="106" width="92" height="8" rx="4" fill="var(--color-border)" />
        <rect x="152" y="122" width="64" height="8" rx="4" fill="var(--color-border)" />
        <circle cx="222" cy="150" r="16" fill="var(--color-accent)" />
        <path
          d="M215 150l5 5 10-11"
          fill="none"
          stroke="var(--color-on-accent)"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>

      {/* Front sheet: the patient record */}
      <rect
        x="60"
        y="22"
        width="118"
        height="150"
        rx="14"
        fill="var(--color-panel)"
        stroke="var(--color-border)"
        strokeWidth="2"
      />
      <rect
        x="60"
        y="22"
        width="118"
        height="34"
        rx="14"
        fill="var(--color-accent)"
      />
      <rect x="60" y="42" width="118" height="14" fill="var(--color-accent)" />
      {/* Medical cross */}
      <rect x="112" y="30" width="14" height="30" rx="3" fill="var(--color-on-accent)" />
      <rect x="104" y="38" width="30" height="14" rx="3" fill="var(--color-on-accent)" />

      {/* Pulse line */}
      <path
        d="M72 92h12l6 -16 10 32 8 -24 6 8h18"
        fill="none"
        stroke="var(--color-accent)"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Patient info fields */}
      <rect x="72" y="110" width="88" height="9" rx="4.5" fill="var(--color-border-strong)" />
      <rect x="72" y="128" width="64" height="7" rx="3.5" fill="var(--color-border)" />
      <rect x="72" y="144" width="74" height="7" rx="3.5" fill="var(--color-border)" />
      <rect x="72" y="160" width="52" height="7" rx="3.5" fill="var(--color-border)" />
    </svg>
  )
}
