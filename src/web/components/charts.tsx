import { type PointerEvent, useState } from 'react';
import type { Insights, PaySummary } from '../../shared/types.ts';
import { count, day, people, shortMoney, wholeMoney } from '../display.ts';

const WIDTH = 640;
const HEIGHT = 220;
const LEFT = 52;
const BOTTOM = 26;
const TOP = 14;

function niceTicks(max: number): number[] {
  const magnitude = 10 ** Math.floor(Math.log10(max / 4));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * magnitude).find((s) => s * 4 >= max)!;
  return Array.from({ length: Math.ceil(max / step - 1e-9) + 1 }, (_, i) => i * step);
}

export function TrendChart({ trend, currency }: { trend: Insights['trend']; currency: string }) {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(...trend.map((point) => point.total));
  if (trend.length === 0 || max === 0) return <p className="empty">Nobody was paid in this period.</p>;
  const ticks = niceTicks(max);
  const top = ticks.at(-1)!;
  const x = (index: number) => LEFT + (index / (trend.length - 1)) * (WIDTH - LEFT - 16);
  const y = (total: number) => TOP + (1 - total / top) * (HEIGHT - TOP - BOTTOM);
  const line = trend.map((point, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(point.total).toFixed(1)}`).join('');
  const follow = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const at = ((event.clientX - box.left) / box.width) * WIDTH;
    const index = Math.round(((at - LEFT) / (WIDTH - LEFT - 16)) * (trend.length - 1));
    setActive(Math.min(trend.length - 1, Math.max(0, index)));
  };
  const shown = trend[active ?? trend.length - 1]!;
  return (
    <figure className="chart">
      <figcaption aria-live="off">
        <strong>{wholeMoney(shown.total, currency)}</strong> a year for {people(shown.headcount)} on {day(shown.date)}
      </figcaption>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img"
        aria-label={`Annual payroll went from ${wholeMoney(trend[0]!.total, currency)} on ${day(trend[0]!.date)} to ${wholeMoney(trend.at(-1)!.total, currency)} on ${day(trend.at(-1)!.date)}`}
        onPointerMove={follow} onPointerDown={follow} onPointerLeave={() => setActive(null)}
      >
        {ticks.map((tick) => (
          <g key={tick}>
            <line className="grid" x1={LEFT} x2={WIDTH - 16} y1={y(tick)} y2={y(tick)} />
            <text x={LEFT - 8} y={y(tick) + 4} textAnchor="end">{shortMoney(tick)}</text>
          </g>
        ))}
        {trend.map((point, i) =>
          i % 6 === 0 && i < trend.length - 2 ? (
            <text key={point.date} x={x(i)} y={HEIGHT - 6} textAnchor="middle">
              {new Date(point.date).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })}
            </text>
          ) : null,
        )}
        <path className="line" d={line} />
        {active !== null && <line className="cross" x1={x(active)} x2={x(active)} y1={TOP} y2={HEIGHT - BOTTOM} />}
        <circle className="dot" cx={x(active ?? trend.length - 1)} cy={y(shown.total)} r={5} />
      </svg>
    </figure>
  );
}

export function Histogram({ bars, currency, median }: { bars: Insights['histogram']; currency: string; median: number }) {
  const [active, setActive] = useState<number | null>(null);
  const ticks = niceTicks(Math.max(4, ...bars.map((bar) => bar.count)));
  const top = ticks.at(-1)!;
  const slot = (WIDTH - LEFT - 16) / bars.length;
  const y = (value: number) => TOP + (1 - value / top) * (HEIGHT - TOP - BOTTOM);
  const middle = Math.max(0, bars.findLastIndex((bar) => bar.from <= median));
  const shown = bars[active ?? middle]!;
  const shownIndex = active ?? middle;
  const range =
    shownIndex === bars.length - 1 && bars.length > 1
      ? `${shortMoney(shown.from)} ${currency} or more`
      : `${shortMoney(shown.from)} to ${shortMoney(shown.to)} ${currency}`;
  return (
    <figure className="chart">
      <figcaption>
        <strong>{people(shown.count)}</strong> {shown.count === 1 ? 'earns' : 'earn'} {range}{active === null && ', where the median lies'}
      </figcaption>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label="Number of people by annual salary" onPointerLeave={() => setActive(null)}>
        {ticks.map((tick) => (
          <g key={tick}>
            <line className="grid" x1={LEFT} x2={WIDTH - 16} y1={y(tick)} y2={y(tick)} />
            <text x={LEFT - 8} y={y(tick) + 4} textAnchor="end">{count(tick)}</text>
          </g>
        ))}
        {bars.map((bar, i) => (
          <g key={bar.from} onPointerEnter={() => setActive(i)} onPointerDown={() => setActive(i)}>
            <rect className="hit" x={LEFT + i * slot} y={TOP} width={slot} height={HEIGHT - TOP - BOTTOM} />
            <path className={i === shownIndex ? 'bar on' : 'bar'} d={roundedBar(LEFT + i * slot + 1, y(bar.count), slot - 2, HEIGHT - BOTTOM)} />
            {(bars.length < 9 || i % 2 === 0) && <text x={LEFT + i * slot} y={HEIGHT - 6} textAnchor="middle">{shortMoney(bar.from)}</text>}
          </g>
        ))}
      </svg>
    </figure>
  );
}

function roundedBar(x: number, top: number, width: number, base: number): string {
  const r = Math.min(4, base - top, width / 2);
  return `M${x},${base}V${top + r}Q${x},${top} ${x + r},${top}H${x + width - r}Q${x + width},${top} ${x + width},${top + r}V${base}Z`;
}

/** Middle half as a band and the median as a tick, all rows on one scale. */
export function RangeBar({ pay, scaleMax, marker, label }: { pay: Pick<PaySummary, 'p25' | 'median' | 'p75'>; scaleMax: number; marker?: number; label: string }) {
  const at = (value: number) => `${Math.min(100, (value / scaleMax) * 100)}%`;
  if (pay.p25 === null || pay.median === null || pay.p75 === null) return null;
  return (
    <div className="range" role="img" aria-label={label} title={label}>
      <svg width="100%" height="18" aria-hidden="true">
        <line className="track" x1="0" x2="100%" y1="9" y2="9" />
        <rect className="band" x={at(pay.p25)} width={`${Math.max(0.5, ((pay.p75 - pay.p25) / scaleMax) * 100)}%`} y="4" height="10" rx="3" />
        <line className="median" x1={at(pay.median)} x2={at(pay.median)} y1="1" y2="17" />
        {marker !== undefined && <circle className="marker" cx={at(marker)} cy="9" r="5" />}
      </svg>
    </div>
  );
}
