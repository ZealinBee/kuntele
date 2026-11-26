/**
 * The dashboard's charts. Shared conventions:
 *
 * - thin marks: 2 px lines, bars at most 24 px wide, dots of 5 px radius
 * - a 2 px gap in the card colour separates touching segments and rings dots
 * - grid lines and axes are quiet; the data is the only loud thing
 * - two or more series always get a legend, and every chart has a tooltip
 * - colours come from the validated tokens in index.css
 */

import type { ReactNode } from 'react'
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

import type { ErrorCategory } from '@/features/dictation/api'
import { CATEGORIES, CATEGORY_COLORS, CATEGORY_ORDER } from '@/features/dictation/categories'
import { parseIsoDate } from '@/lib/dates'

import type { Dashboard } from './api'

const AXIS = {
  stroke: 'var(--chart-grid)',
  tick: { fill: 'var(--chart-axis)', fontSize: 12 },
  tickLine: false,
} as const

const SURFACE = 'var(--card)'

/** "2026-11-26" -> "26.11." */
const shortDate = (iso: string) => {
  const date = parseIsoDate(iso)
  return `${date.getDate()}.${date.getMonth() + 1}.`
}

const percent = (fraction: number) => `${Math.round(fraction * 100)}%`

/** The frame every tooltip shares. */
function TooltipCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="bg-popover text-popover-foreground shadow-lift rounded-lg border px-3 py-2 text-xs">
      <p className="mb-1 font-medium">{title}</p>
      <div className="grid gap-0.5">{children}</div>
    </div>
  )
}

function TooltipRow({ color, label, value }: { color?: string; label: string; value: string }) {
  return (
    <p className="flex items-center gap-2">
      {color && <span className="size-2 rounded-[2px]" style={{ background: color }} />}
      <span className="text-muted-foreground">{label}</span>
      <span className="ml-auto pl-3 font-medium tabular-nums">{value}</span>
    </p>
  )
}

/** A legend: a swatch and a name per series. Text stays in the normal ink colour. */
export function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <ul className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-xs">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px]" style={{ background: item.color }} />
          {item.label}
        </li>
      ))}
    </ul>
  )
}

/** The same data as a table, for screen readers. */
function HiddenTable({ caption, head, rows }: { caption: string; head: string[]; rows: string[][] }) {
  return (
    <table className="sr-only">
      <caption>{caption}</caption>
      <thead>
        <tr>
          {head.map((cell) => (
            <th key={cell}>{cell}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <tr key={index}>
            {row.map((cell, cellIndex) => (
              <td key={cellIndex}>{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

// --- Dictation accuracy over time ----------------------------------------------

interface AccuracyChartProps {
  points: Dashboard['accuracy']
  /** The review threshold (0 to 1), drawn as a reference line. */
  threshold: number
}

export function AccuracyChart({ points, threshold }: AccuracyChartProps) {
  return (
    <div aria-hidden={false}>
      <HiddenTable
        caption="Average dictation accuracy per day"
        head={['Day', 'Accuracy', 'Dictations']}
        rows={points.map((point) => [point.date, percent(point.accuracy), String(point.attempts)])}
      />
      <div className="h-64" aria-hidden="true">
        <ResponsiveContainer>
          <ComposedChart data={points} margin={{ top: 12, right: 12, bottom: 0, left: -12 }}>
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
            <XAxis dataKey="date" tickFormatter={shortDate} minTickGap={24} {...AXIS} />
            <YAxis domain={[0, 1]} ticks={[0, 0.25, 0.5, 0.75, 1]} tickFormatter={percent} {...AXIS} axisLine={false} />
            <ReferenceLine
              y={threshold}
              stroke="var(--chart-axis)"
              strokeWidth={1}
              label={{
                value: `Review threshold ${percent(threshold)}`,
                position: 'insideBottomRight',
                fill: 'var(--chart-axis)',
                fontSize: 11,
              }}
            />
            <Area
              dataKey="accuracy"
              type="monotone"
              stroke="none"
              fill="var(--chart-accent)"
              fillOpacity={0.1}
              isAnimationActive={false}
            />
            <Line
              dataKey="accuracy"
              type="monotone"
              stroke="var(--chart-accent)"
              strokeWidth={2}
              strokeLinecap="round"
              dot={{ r: 4, fill: 'var(--chart-accent)', stroke: SURFACE, strokeWidth: 2 }}
              activeDot={{ r: 6, fill: 'var(--chart-accent)', stroke: SURFACE, strokeWidth: 2 }}
              isAnimationActive={false}
            />
            <Tooltip
              cursor={{ stroke: 'var(--chart-axis)', strokeWidth: 1 }}
              content={({ active, payload }) => {
                const point = payload?.[0]?.payload as Dashboard['accuracy'][number] | undefined
                if (!active || !point) return null
                return (
                  <TooltipCard title={shortDate(point.date)}>
                    <TooltipRow label="Accuracy" value={percent(point.accuracy)} />
                    <TooltipRow label="Dictations" value={String(point.attempts)} />
                  </TooltipCard>
                )
              }}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

// --- Errors by category per week ------------------------------------------------

export function ErrorsChart({ weeks }: { weeks: Dashboard['errors_by_week'] }) {
  // Only categories that actually occur get a place in the stack and the legend.
  const present = CATEGORY_ORDER.filter((category) => weeks.some((week) => week[category] > 0))

  return (
    <div className="grid gap-4">
      <HiddenTable
        caption="Dictation errors per week, by kind"
        head={['Week of', ...present.map((category) => CATEGORIES[category].label)]}
        rows={weeks.map((week) => [
          week.week_start,
          ...present.map((category) => String(week[category])),
        ])}
      />
      <Legend
        items={present.map((category) => ({
          label: CATEGORIES[category].label,
          color: CATEGORY_COLORS[category],
        }))}
      />
      <div className="h-64" aria-hidden="true">
        <ResponsiveContainer>
          <BarChart data={weeks} margin={{ top: 4, right: 12, bottom: 0, left: -20 }}>
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
            <XAxis dataKey="week_start" tickFormatter={shortDate} {...AXIS} />
            <YAxis allowDecimals={false} {...AXIS} axisLine={false} />
            {present.map((category) => (
              <Bar
                key={category}
                dataKey={category}
                stackId="errors"
                fill={CATEGORY_COLORS[category]}
                // The gap in the card colour is what separates the segments.
                stroke={SURFACE}
                strokeWidth={2}
                maxBarSize={24}
                isAnimationActive={false}
              />
            ))}
            <Tooltip
              cursor={{ fill: 'var(--muted)', opacity: 0.5 }}
              content={({ active, payload, label }) => {
                if (!active || !payload?.length) return null
                const rows = payload.filter((entry) => Number(entry.value) > 0)
                return (
                  <TooltipCard title={`Week of ${shortDate(String(label))}`}>
                    {rows.length === 0 && <p className="text-muted-foreground">No errors</p>}
                    {rows.map((entry) => {
                      const category = entry.dataKey as ErrorCategory
                      return (
                        <TooltipRow
                          key={category}
                          color={CATEGORY_COLORS[category]}
                          label={CATEGORIES[category].label}
                          value={String(entry.value)}
                        />
                      )
                    })}
                  </TooltipCard>
                )
              }}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

// --- Listening minutes per day --------------------------------------------------

const LISTENING_SERIES = [
  { key: 'extensive', label: 'Extensive (outside the app)', color: 'var(--chart-extensive)' },
  { key: 'intensive', label: 'Intensive (in Kuuntele)', color: 'var(--chart-intensive)' },
] as const

export function ListeningChart({ days }: { days: Dashboard['listening'] }) {
  return (
    <div className="grid gap-4">
      <HiddenTable
        caption="Listening minutes per day"
        head={['Day', 'Extensive', 'Intensive']}
        rows={days.map((day) => [day.date, String(day.extensive), String(day.intensive)])}
      />
      <Legend items={LISTENING_SERIES.map(({ label, color }) => ({ label, color }))} />
      <div className="h-56" aria-hidden="true">
        <ResponsiveContainer>
          <BarChart data={days} margin={{ top: 4, right: 12, bottom: 0, left: -20 }}>
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
            <XAxis dataKey="date" tickFormatter={shortDate} minTickGap={28} {...AXIS} />
            <YAxis allowDecimals={false} {...AXIS} axisLine={false} />
            {LISTENING_SERIES.map((series) => (
              <Bar
                key={series.key}
                dataKey={series.key}
                stackId="minutes"
                fill={series.color}
                stroke={SURFACE}
                strokeWidth={2}
                maxBarSize={24}
                isAnimationActive={false}
              />
            ))}
            <Tooltip
              cursor={{ fill: 'var(--muted)', opacity: 0.5 }}
              content={({ active, payload, label }) => {
                const day = payload?.[0]?.payload as Dashboard['listening'][number] | undefined
                if (!active || !day) return null
                return (
                  <TooltipCard title={shortDate(String(label))}>
                    <TooltipRow color="var(--chart-extensive)" label="Extensive" value={`${Math.round(day.extensive)} min`} />
                    <TooltipRow color="var(--chart-intensive)" label="Intensive" value={`${Math.round(day.intensive)} min`} />
                  </TooltipCard>
                )
              }}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

// --- Speech rate against accuracy -----------------------------------------------

export function SpeedChart({ clips }: { clips: Dashboard['wpm_accuracy'] }) {
  return (
    <div>
      <HiddenTable
        caption="Speech rate and dictation accuracy per clip"
        head={['Clip', 'Words per minute', 'Accuracy']}
        rows={clips.map((clip) => [
          clip.title,
          String(Math.round(clip.words_per_minute)),
          percent(clip.accuracy),
        ])}
      />
      <div className="h-64" aria-hidden="true">
        <ResponsiveContainer>
          <ScatterChart margin={{ top: 12, right: 16, bottom: 16, left: -12 }}>
            <CartesianGrid stroke="var(--chart-grid)" />
            <XAxis
              type="number"
              dataKey="words_per_minute"
              domain={['dataMin - 15', 'dataMax + 15']}
              tickFormatter={(value: number) => String(Math.round(value))}
              label={{ value: 'words per minute', position: 'insideBottom', offset: -8, fill: 'var(--chart-axis)', fontSize: 12 }}
              {...AXIS}
            />
            <YAxis type="number" dataKey="accuracy" domain={[0, 1]} ticks={[0, 0.25, 0.5, 0.75, 1]} tickFormatter={percent} {...AXIS} axisLine={false} />
            <Scatter
              data={clips}
              fill="var(--chart-accent)"
              stroke={SURFACE}
              strokeWidth={2}
              // A dot of radius 6; the ring keeps overlapping dots apart.
              shape={(props: { cx?: number; cy?: number }) => (
                <circle cx={props.cx} cy={props.cy} r={6} fill="var(--chart-accent)" stroke={SURFACE} strokeWidth={2} />
              )}
              isAnimationActive={false}
            />
            <Tooltip
              cursor={false}
              content={({ active, payload }) => {
                const clip = payload?.[0]?.payload as Dashboard['wpm_accuracy'][number] | undefined
                if (!active || !clip) return null
                return (
                  <TooltipCard title={clip.title}>
                    <TooltipRow label="Speech rate" value={`${Math.round(clip.words_per_minute)} wpm`} />
                    <TooltipRow label="Accuracy" value={percent(clip.accuracy)} />
                    <TooltipRow label="Dictations" value={String(clip.attempts)} />
                  </TooltipCard>
                )
              }}
            />
          </ScatterChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

// --- Extensive against intensive: a meter, not a chart --------------------------

export function RatioMeter({ ratio }: { ratio: Dashboard['ratio'] }) {
  if (ratio.extensive_pct === null) {
    return (
      <p className="text-muted-foreground text-sm">
        Log some listening, or work through a clip, to see how your time divides.
      </p>
    )
  }
  const { extensive_pct: extensive, target_pct: target } = ratio
  const difference = extensive - target
  const verdict =
    Math.abs(difference) <= 5
      ? 'On target.'
      : difference < 0
        ? 'More easy listening would bring you to your target.'
        : 'More focused work in Kuuntele would bring you to your target.'

  return (
    <div>
      <p className="flex items-baseline gap-2">
        <span className="numeral text-4xl">{extensive}%</span>
        <span className="text-muted-foreground text-sm">
          extensive, last {ratio.days} days · target {target}%
        </span>
      </p>
      <div
        role="meter"
        aria-label="Share of listening that is extensive"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={extensive}
        className="relative mt-4 h-3"
      >
        <div className="flex h-full gap-0.5 overflow-hidden rounded-full">
          <div style={{ width: `${extensive}%`, background: 'var(--chart-extensive)' }} />
          <div className="flex-1" style={{ background: 'var(--chart-intensive)' }} />
        </div>
        {/* The target, as a tick across the bar. */}
        <div
          className="bg-foreground absolute -top-1.5 h-6 w-0.5 rounded-full"
          style={{ left: `${target}%` }}
          aria-hidden="true"
        />
      </div>
      <div className="text-muted-foreground mt-3 flex justify-between text-xs">
        <span>{Math.round(ratio.extensive_minutes)} min extensive</span>
        <span>{Math.round(ratio.intensive_minutes)} min intensive</span>
      </div>
      <p className="mt-3 text-sm">{verdict}</p>
    </div>
  )
}
