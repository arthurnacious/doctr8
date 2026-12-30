/** Three huge-number glance tiles: today, yesterday, this month. */
import { useCountUp } from '#/lib/hooks/useCountUp'
import { compactRand } from '../reports/format'

function Tile({
  tone,
  label,
  value,
  caption,
  subCaption,
}: {
  tone: 'navy' | 'card'
  label: string
  value: number
  caption: string
  subCaption?: string
}) {
  const animated = useCountUp(value)
  const isNavy = tone === 'navy'

  return (
    <div
      className={`flex flex-col gap-1 rounded-[28px] p-6 ${
        isNavy ? 'glow-tile on-navy bg-navy' : 'bg-card'
      }`}
    >
      <p className={`text-sm ${isNavy ? 'text-on-navy-muted' : 'text-muted'}`}>
        {label}
      </p>
      <p
        className={`stat-figure tabular-nums ${isNavy ? 'text-on-navy' : 'text-text'}`}
      >
        {animated}
      </p>
      <p className={`text-sm ${isNavy ? 'text-on-navy-muted' : 'text-muted'}`}>
        {caption}
      </p>
      {subCaption && (
        <p className="text-sm font-semibold text-teal-text">{subCaption}</p>
      )}
    </div>
  )
}

export function StatTiles({
  todaySeen,
  todayTotal,
  yesterdaySeen,
  monthVisits,
  monthCollectedCents,
}: {
  todaySeen: number
  todayTotal: number
  yesterdaySeen: number
  monthVisits: number
  monthCollectedCents: number | undefined
}) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
      <Tile
        tone="navy"
        label="Today"
        value={todaySeen}
        caption={`of ${todayTotal} seen`}
      />
      <Tile
        tone="card"
        label="Yesterday"
        value={yesterdaySeen}
        caption="patients seen"
      />
      <Tile
        tone="card"
        label="This month"
        value={monthVisits}
        caption="visits"
        subCaption={
          monthCollectedCents !== undefined
            ? `${compactRand(monthCollectedCents)} collected`
            : undefined
        }
      />
    </div>
  )
}
