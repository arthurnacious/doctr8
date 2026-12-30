/**
 * Ctrl/Cmd K, for everyone — power mode only changes how much else the
 * keyboard can do. A combobox (WAI-ARIA combobox-with-listbox pattern):
 * typing filters every section at once, Up/Down move across all of them,
 * Enter runs whatever's active, Escape closes.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { Search } from 'lucide-react'

import {
  closeCommandPalette,
  useCommandPaletteOpen,
} from '#/lib/command-palette'
import { Kbd } from '#/components/ui/Kbd'
import { useSession } from '#/lib/auth/session'
import { fuzzyFilter } from './fuzzy'
import {
  useActionItems,
  useAppearanceItems,
  useNavigationItems,
  useRecentItems,
  useSettingsItems,
} from './items'
import { normalizePatientQuery, usePalettePatientSearch } from './patients'
import { recordRecentPatient } from './recent'
import { SECTION_LABELS, SECTION_ORDER } from './types'
import type { PaletteItem, PaletteSection } from './types'
import type { PatientListItem } from '#/features/patients/types'

const EASE = '[transition-timing-function:cubic-bezier(0.16,1,0.3,1)]'

function patientLabel(row: PatientListItem): string {
  return `${row.last_name}, ${row.first_name}`
}

function patientDescription(row: PatientListItem): string {
  const dob = row.date_of_birth
    ? new Date(
        `${row.date_of_birth.slice(0, 10)}T00:00:00Z`,
      ).toLocaleDateString('en-ZA', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      })
    : '—'
  return `File ${row.account_no} · Dep ${row.dependant_code} · DOB ${dob}`
}

export function CommandPalette() {
  const open = useCommandPaletteOpen()
  const session = useSession()
  const powerModeOn = session.status === 'signed_in' && session.user.power_mode
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const optionRefs = useRef<Map<string, HTMLLIElement>>(new Map())

  const recent = useRecentItems(navigate)
  const actions = useActionItems(navigate)
  const navigation = useNavigationItems(navigate)
  const settings = [...useSettingsItems(navigate), ...useAppearanceItems()]
  const patientSearch = usePalettePatientSearch(open ? query : '')

  const close = () => {
    closeCommandPalette()
    setQuery('')
    setActive(0)
  }

  const run = (item: PaletteItem) => {
    item.run()
    close()
  }

  const runPatient = (row: PatientListItem) => {
    if (session.status === 'signed_in' && session.practice) {
      recordRecentPatient(session.user.id, session.practice.id, {
        accountId: row.account_id,
        patientId: row.patient_id,
        label: patientLabel(row),
        description: patientDescription(row),
      })
    }
    void navigate({
      to: '/patients/file/$accountId',
      params: { accountId: row.account_id },
      search: { patient: row.patient_id },
    })
    close()
  }

  const normalized = normalizePatientQuery(query)
  const showPatients = normalized.trim().length >= 2

  const sections = useMemo((): Array<{
    section: PaletteSection
    items: Array<PaletteItem>
  }> => {
    const base: Array<{ section: PaletteSection; items: Array<PaletteItem> }> =
      query.trim()
        ? [
            {
              section: 'recent',
              items: fuzzyFilter(query, recent, (i) => i.label),
            },
            {
              section: 'actions',
              items: fuzzyFilter(query, actions, (i) => i.label),
            },
            {
              section: 'navigation',
              items: fuzzyFilter(query, navigation, (i) => i.label),
            },
            {
              section: 'settings',
              items: fuzzyFilter(query, settings, (i) => i.label),
            },
          ]
        : [
            { section: 'recent', items: recent },
            { section: 'actions', items: actions },
            { section: 'navigation', items: navigation },
            { section: 'settings', items: settings },
          ]
    return SECTION_ORDER.filter((s) => s !== 'patients')
      .map((s) => base.find((b) => b.section === s))
      .filter(
        (b): b is { section: PaletteSection; items: Array<PaletteItem> } =>
          Boolean(b && b.items.length > 0),
      )
  }, [query, recent, actions, navigation, settings])

  const patientRows = showPatients ? (patientSearch.data?.items ?? []) : []
  const flatCount =
    sections.reduce((n, s) => n + s.items.length, 0) + patientRows.length

  useEffect(() => {
    setActive(0)
  }, [query, patientRows.length, sections.length])

  useEffect(() => {
    if (!open) return
    const previous = document.activeElement as HTMLElement | null
    document.body.style.overflow = 'hidden'
    const t = setTimeout(() => inputRef.current?.focus(), 0)
    return () => {
      document.body.style.overflow = ''
      clearTimeout(t)
      previous?.focus()
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        close()
        return
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setActive((a) => Math.min(flatCount - 1, a + 1))
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setActive((a) => Math.max(0, a - 1))
        return
      }
      if (e.key === 'Enter') {
        e.preventDefault()
        let i = active
        if (showPatients && i < patientRows.length) {
          runPatient(patientRows[i])
          return
        }
        i -= patientRows.length
        for (const s of sections) {
          if (i < s.items.length) {
            run(s.items[i])
            return
          }
          i -= s.items.length
        }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, active, flatCount, sections, patientRows, showPatients])

  useEffect(() => {
    const id = `opt-${active}`
    optionRefs.current.get(id)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  if (!open) return null

  let cursor = 0
  const activeId = `cp-opt-${active}`

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[10vh]">
      <button
        type="button"
        aria-label="Close command palette"
        tabIndex={-1}
        onClick={close}
        className="absolute inset-0 bg-page/80"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className={`relative flex max-h-[70vh] w-full max-w-xl flex-col overflow-hidden rounded-lg border border-border-strong bg-panel ${EASE}`}
      >
        <div className="flex items-center gap-3 border-b border-border px-4">
          <Search className="size-4 shrink-0 text-muted" aria-hidden="true" />
          <input
            ref={inputRef}
            role="combobox"
            aria-expanded="true"
            aria-controls="cp-listbox"
            aria-activedescendant={flatCount > 0 ? activeId : undefined}
            aria-autocomplete="list"
            aria-label="Search patients, actions and pages"
            placeholder="Search patients, actions and pages…"
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="min-h-14 flex-1 bg-transparent text-base text-text placeholder:text-subtle"
          />
        </div>

        <ul
          id="cp-listbox"
          role="listbox"
          aria-label="Results"
          className="flex-1 overflow-y-auto p-2"
        >
          {showPatients && (
            <li role="presentation">
              <p
                role="presentation"
                className="px-2 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-subtle"
              >
                {SECTION_LABELS.patients}
              </p>
              <ul role="group" aria-label={SECTION_LABELS.patients}>
                {patientSearch.isLoading && (
                  <li className="px-2 py-3 text-sm text-muted">Searching…</li>
                )}
                {!patientSearch.isLoading && patientRows.length === 0 && (
                  <li className="px-2 py-3 text-sm text-muted">
                    No patients found
                  </li>
                )}
                {patientRows.map((row, i) => {
                  const id = `cp-opt-${i}`
                  const isActive = cursor === active
                  cursor++
                  return (
                    <li
                      key={row.patient_id}
                      id={id}
                      role="option"
                      aria-selected={isActive}
                      ref={(el) => {
                        if (el) optionRefs.current.set(id, el)
                        else optionRefs.current.delete(id)
                      }}
                      onMouseEnter={() => setActive(i)}
                      onClick={() => runPatient(row)}
                      className={`flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-md px-2 text-sm ${isActive ? 'bg-raised text-text' : 'text-text'}`}
                    >
                      <span className="font-medium">{patientLabel(row)}</span>
                      <span className="shrink-0 text-xs text-subtle">
                        {patientDescription(row)}
                      </span>
                    </li>
                  )
                })}
              </ul>
            </li>
          )}

          {sections.map(({ section, items }) => (
            <li key={section} role="presentation">
              <p
                role="presentation"
                className="px-2 pb-1 pt-3 text-xs font-semibold uppercase tracking-wide text-subtle"
              >
                {SECTION_LABELS[section]}
              </p>
              <ul role="group" aria-label={SECTION_LABELS[section]}>
                {items.map((item) => {
                  const index = cursor
                  const id = `cp-opt-${index}`
                  const isActive = index === active
                  cursor++
                  const Icon = item.icon
                  return (
                    <li
                      key={item.id}
                      id={id}
                      role="option"
                      aria-selected={isActive}
                      ref={(el) => {
                        if (el) optionRefs.current.set(id, el)
                        else optionRefs.current.delete(id)
                      }}
                      onMouseEnter={() => setActive(index)}
                      onClick={() => run(item)}
                      className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2 text-sm ${isActive ? 'bg-raised text-text' : 'text-text'}`}
                    >
                      <Icon
                        className="size-4 shrink-0 text-muted"
                        aria-hidden="true"
                      />
                      <span className="flex-1">{item.label}</span>
                      {item.description && (
                        <span className="text-xs text-subtle">
                          {item.description}
                        </span>
                      )}
                      {powerModeOn && item.shortcut && (
                        <Kbd keys={item.shortcut} />
                      )}
                    </li>
                  )
                })}
              </ul>
            </li>
          ))}

          {flatCount === 0 && (
            <li className="px-2 py-6 text-center text-sm text-muted">
              Nothing matches "{query}"
            </li>
          )}
        </ul>
      </div>
    </div>
  )
}
