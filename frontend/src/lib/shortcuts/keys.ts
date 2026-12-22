/**
 * The shortcut key grammar: `"mod+k"` (modifiers joined with a key by `+`),
 * or `"g d"` for a chord (keys pressed one after another, space-separated).
 * `mod` is Cmd on Apple platforms and Ctrl elsewhere.
 */
export interface ShortcutStep {
  key: string
  mod?: boolean
  shift?: boolean
  alt?: boolean
}

/** Named keys shown and matched under a friendlier spelling. */
const NAMED_KEYS: Record<string, string> = {
  ' ': 'space',
  arrowup: 'arrowup',
  arrowdown: 'arrowdown',
  arrowleft: 'arrowleft',
  arrowright: 'arrowright',
  enter: 'enter',
  escape: 'escape',
  tab: 'tab',
}

const DISPLAY_KEYS: Record<string, string> = {
  space: 'Space',
  arrowup: '↑',
  arrowdown: '↓',
  arrowleft: '←',
  arrowright: '→',
  enter: 'Enter',
  escape: 'Esc',
  tab: 'Tab',
}

function normalizeKeyName(raw: string): string {
  const lower = raw.toLowerCase()
  return NAMED_KEYS[lower] ?? lower
}

/** `"mod+k"` or `"g d"` → parsed steps. One step per chord press. */
export function parseKeys(spec: string): Array<ShortcutStep> {
  return spec
    .trim()
    .split(/\s+/)
    .map((token) => {
      const parts = token.split('+')
      const key = normalizeKeyName(parts.pop() ?? '')
      const step: ShortcutStep = { key }
      for (const mod of parts) {
        if (mod === 'mod') step.mod = true
        else if (mod === 'shift') step.shift = true
        else if (mod === 'alt') step.alt = true
      }
      return step
    })
}

/** True on Apple platforms, where `mod` means Cmd rather than Ctrl. */
export function isApplePlatform(
  platform: string = typeof navigator === 'undefined' ? '' : navigator.platform,
): boolean {
  return /Mac|iPhone|iPad/.test(platform)
}

/**
 * A symbol like `?` already needs Shift on most layouts — `e.key` reports
 * the character either way, so matching it shouldn't also demand (or
 * forbid) a Shift that varies by keyboard layout.
 */
function shiftSensitive(key: string): boolean {
  return key.length !== 1 || /[a-z0-9]/.test(key)
}

/** Does this keydown event satisfy this one step of a shortcut? */
export function matchesStep(
  step: ShortcutStep,
  e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>,
  isMac: boolean = isApplePlatform(),
): boolean {
  if (normalizeKeyName(e.key) !== step.key) return false
  const modHeld = isMac ? e.metaKey : e.ctrlKey
  const otherModHeld = isMac ? e.ctrlKey : e.metaKey
  if (otherModHeld) return false
  if (modHeld !== Boolean(step.mod)) return false
  if (shiftSensitive(step.key) && e.shiftKey !== Boolean(step.shift)) return false
  if (e.altKey !== Boolean(step.alt)) return false
  return true
}

/**
 * While typing, only this allow-list of shortcuts fires: open the palette,
 * save, and sign/submit. Everything else — modifier combo or not — stays
 * silent so it never clashes with text editing (Ctrl+A, Ctrl+Z, Ctrl+B in
 * rich text, and so on). A shortcut can still opt in explicitly with
 * `allowInInputs` for a case this list doesn't cover.
 */
export function isAllowedWhileTyping(step: ShortcutStep): boolean {
  if (step.alt || step.shift) return false
  if (step.mod) return step.key === 'k' || step.key === 's' || step.key === 'enter'
  return step.key === 'escape'
}

function displayKey(key: string): string {
  return DISPLAY_KEYS[key] ?? (key.length === 1 ? key.toUpperCase() : key)
}

function formatStep(step: ShortcutStep, isMac: boolean): string {
  const parts: Array<string> = []
  if (step.mod) parts.push(isMac ? '⌘' : 'Ctrl')
  if (step.alt) parts.push(isMac ? '⌥' : 'Alt')
  if (step.shift) parts.push(isMac ? '⇧' : 'Shift')
  parts.push(displayKey(step.key))
  return isMac ? parts.join('') : parts.join('+')
}

/** `"mod+k"` → "⌘K" / "Ctrl+K"; `"g d"` → "G then D". */
export function formatKeys(
  spec: string,
  isMac: boolean = isApplePlatform(),
): string {
  return parseKeys(spec)
    .map((step) => formatStep(step, isMac))
    .join(' then ')
}

/** Each step of a chord as its own badge label, e.g. `["G", "D"]`. */
export function formatKeySteps(
  spec: string,
  isMac: boolean = isApplePlatform(),
): Array<string> {
  return parseKeys(spec).map((step) => formatStep(step, isMac))
}

const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT'])

/** Is the user mid-keystroke in a field, where plain-letter shortcuts must stay silent? */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (EDITABLE_TAGS.has(target.tagName)) return true
  return target.isContentEditable
}
