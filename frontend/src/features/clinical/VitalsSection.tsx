import { useEffect, useId, useRef, useState } from 'react'
import { AlertTriangle } from 'lucide-react'

import { Alert } from '#/components/ui/Field'
import { Sparkline } from '#/features/reports/charts/Sparkline'
import { errorMessage } from '#/lib/api/errors'
import { useCan } from '#/lib/auth/session'
import { useDebouncedValue } from '#/lib/hooks/useDebouncedValue'
import { useSaveVitals, useVitals, useVitalsTrend } from './api'
import type { Vitals, VitalsDraft } from './types'

const SAVE_DELAY_MS = 2500

interface FieldSpec {
  key: keyof VitalsDraft
  label: string
  unit: string
  step?: string
}

const FIELDS: ReadonlyArray<FieldSpec> = [
  { key: 'systolic_bp', label: 'Systolic BP', unit: 'mmHg' },
  { key: 'diastolic_bp', label: 'Diastolic BP', unit: 'mmHg' },
  { key: 'pulse_bpm', label: 'Pulse', unit: 'bpm' },
  { key: 'temperature_celsius', label: 'Temperature', unit: '°C', step: '0.1' },
  { key: 'weight_kg', label: 'Weight', unit: 'kg', step: '0.1' },
  { key: 'height_cm', label: 'Height', unit: 'cm', step: '0.1' },
  { key: 'oxygen_saturation_pct', label: 'Oxygen saturation', unit: '%' },
  { key: 'glucose_mmol_l', label: 'Glucose', unit: 'mmol/L', step: '0.1' },
]

export function VitalsSection({
  encounterId,
  personId,
}: {
  encounterId: string
  personId: string
}) {
  const canView = useCan('clinical_notes.view')
  const vitals = useVitals(encounterId)

  if (!canView) {
    return (
      <section className="rounded-lg border border-border bg-panel p-5">
        <h3 className="mb-2 text-sm font-semibold text-text">Vitals</h3>
        <p className="text-sm text-muted">
          You don't have access to vitals in this practice.
        </p>
      </section>
    )
  }
  if (vitals.isError) {
    return (
      <section className="rounded-lg border border-border bg-panel p-5">
        <Alert>{errorMessage(vitals.error)}</Alert>
      </section>
    )
  }
  if (vitals.data === undefined) {
    return (
      <section className="rounded-lg border border-border bg-panel p-5">
        <p className="text-sm text-muted">Loading vitals…</p>
      </section>
    )
  }
  return (
    <VitalsForm
      encounterId={encounterId}
      personId={personId}
      initial={vitals.data}
    />
  )
}

type Values = Record<keyof VitalsDraft, string>

function toValues(v: Vitals | null): Values {
  return {
    systolic_bp: v?.systolic_bp?.toString() ?? '',
    diastolic_bp: v?.diastolic_bp?.toString() ?? '',
    pulse_bpm: v?.pulse_bpm?.toString() ?? '',
    temperature_celsius: v?.temperature_celsius ?? '',
    weight_kg: v?.weight_kg ?? '',
    height_cm: v?.height_cm ?? '',
    oxygen_saturation_pct: v?.oxygen_saturation_pct?.toString() ?? '',
    glucose_mmol_l: v?.glucose_mmol_l ?? '',
  }
}

function toDraft(values: Values): VitalsDraft {
  const n = (s: string): number | null => (s.trim() === '' ? null : Number(s))
  return {
    systolic_bp: n(values.systolic_bp),
    diastolic_bp: n(values.diastolic_bp),
    pulse_bpm: n(values.pulse_bpm),
    temperature_celsius: n(values.temperature_celsius),
    weight_kg: n(values.weight_kg),
    height_cm: n(values.height_cm),
    oxygen_saturation_pct: n(values.oxygen_saturation_pct),
    glucose_mmol_l: n(values.glucose_mmol_l),
  }
}

function VitalsForm({
  encounterId,
  personId,
  initial,
}: {
  encounterId: string
  personId: string
  initial: Vitals | null
}) {
  const canWrite = useCan('clinical_notes.write')
  const save = useSaveVitals(encounterId)
  const trend = useVitalsTrend(personId)
  const [values, setValues] = useState<Values>(() => toValues(initial))
  const lastSaved = useRef(JSON.stringify(toDraft(values)))

  const debounced = useDebouncedValue(values, SAVE_DELAY_MS)

  useEffect(() => {
    if (!canWrite) return
    const draft = toDraft(debounced)
    const json = JSON.stringify(draft)
    if (json === lastSaved.current) return
    lastSaved.current = json
    save.mutate(draft)
  }, [debounced, canWrite])

  const flagged = new Set(initial?.flags ?? [])
  const current = save.data ?? initial

  return (
    <section className="flex flex-col gap-4 rounded-lg border border-border bg-panel p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-text">Vitals</h3>
        {save.isPending && <p className="text-xs text-muted">Saving…</p>}
      </div>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {FIELDS.map((f) => (
          <VitalField
            key={f.key}
            spec={f}
            value={values[f.key]}
            flagged={flagged.has(f.key as never)}
            readOnly={!canWrite}
            onChange={(v) => setValues((prev) => ({ ...prev, [f.key]: v }))}
          />
        ))}
        <div>
          <p className="text-sm font-medium text-text">BMI</p>
          <p
            className={`mt-1.5 text-base ${flagged.has('bmi') ? 'font-semibold text-danger' : 'text-text'}`}
          >
            {current?.bmi ?? '—'}
          </p>
        </div>
      </div>

      {save.isError && <Alert>{errorMessage(save.error)}</Alert>}

      {trend.data && trend.data.length > 1 && (
        <div className="flex flex-wrap gap-6 border-t border-border pt-4">
          <TrendSparkline
            label="Systolic BP"
            points={trend.data.map((p) => p.systolic_bp)}
          />
          <TrendSparkline
            label="Pulse"
            points={trend.data.map((p) => p.pulse_bpm)}
          />
          <TrendSparkline
            label="Weight (kg)"
            points={trend.data.map((p) =>
              p.weight_kg ? Number(p.weight_kg) : null,
            )}
          />
        </div>
      )}
    </section>
  )
}

function VitalField({
  spec,
  value,
  flagged,
  readOnly,
  onChange,
}: {
  spec: FieldSpec
  value: string
  flagged: boolean
  readOnly: boolean
  onChange: (value: string) => void
}) {
  const id = useId()
  return (
    <div>
      <label
        htmlFor={id}
        className="mb-1.5 flex items-center gap-1 text-sm font-medium text-text"
      >
        {spec.label}
        {flagged && (
          <AlertTriangle aria-hidden="true" className="size-3.5 text-danger" />
        )}
      </label>
      {readOnly ? (
        <p
          className={`text-base ${flagged ? 'font-semibold text-danger' : 'text-text'}`}
        >
          {value ? `${value} ${spec.unit}` : '—'}
        </p>
      ) : (
        <div className="flex items-center gap-1.5">
          <input
            id={id}
            type="number"
            inputMode="decimal"
            step={spec.step}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            aria-invalid={flagged || undefined}
            className="block min-h-10 w-full rounded-lg border border-border bg-card px-2 text-sm text-text hover:border-border-strong aria-[invalid=true]:border-danger"
          />
          <span className="shrink-0 text-xs text-subtle">{spec.unit}</span>
        </div>
      )}
    </div>
  )
}

function TrendSparkline({
  label,
  points,
}: {
  label: string
  points: ReadonlyArray<number | null>
}) {
  const clean = points.filter((p): p is number => p !== null)
  if (clean.length < 2) return null
  return (
    <div>
      <p className="mb-1 text-xs text-muted">{label}</p>
      <Sparkline points={clean} />
    </div>
  )
}
