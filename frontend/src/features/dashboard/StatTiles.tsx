/**
 * Three huge-number glance tiles: today, yesterday, this month.
 * Renders as a fragment (no grid of its own) so its three tiles flow as
 * direct items of the dashboard's single top-row grid, alongside the
 * book-a-patient and next-appointment cards.
 */
import { Fragment } from 'react'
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
    <Fragment>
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
    </Fragment>
  )
}
