import { useEffect, useRef, useState } from 'react';
import { ACTION_GROUPS, type Bucket, type ActionGroup } from '../lib/derive.js';
import { fmtTime } from '../lib/format.js';

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(600);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([entry]) => entry && setWidth(entry.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return { ref, width };
}

export function ActionLegend({ counts }: { counts?: Partial<Record<ActionGroup, number>> }) {
  return (
    <div className="legend" aria-hidden={counts ? undefined : true}>
      {ACTION_GROUPS.map((g) => (
        <span key={g.key}>
          <i style={{ background: g.color }} />
          {g.label}
          {counts && <b className="num" style={{ color: 'var(--text)', fontWeight: 500 }}>{counts[g.key] ?? 0}</b>}
        </span>
      ))}
    </div>
  );
}

/** Stacked bars of outbound requests per time bucket, split by policy outcome. */
export function StackedTimeline({ buckets, height = 180, label }: { buckets: Bucket[]; height?: number; label: string }) {
  const { ref, width } = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const pad = { l: 30, r: 6, t: 8, b: 22 };
  const innerW = Math.max(10, width - pad.l - pad.r);
  const innerH = height - pad.t - pad.b;
  const max = Math.max(4, ...buckets.map((b) => b.total));
  const niceMax = Math.ceil(max / 4) * 4;
  const slot = innerW / Math.max(1, buckets.length);
  const barW = Math.max(2, Math.min(22, slot - 3));
  const y = (v: number) => pad.t + innerH - (v / niceMax) * innerH;
  const ticks = [0, niceMax / 2, niceMax];
  const labelEvery = Math.ceil(buckets.length / Math.max(2, Math.floor(innerW / 90)));
  const hovered = hover !== null ? buckets[hover] : null;
  const total = buckets.reduce((n, b) => n + b.total, 0);

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <svg className="chart" width={width} height={height} role="img" aria-label={`${label}: ${total} requests`}>
        {ticks.map((t) => (
          <g key={t}>
            <line className="grid-line" x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} />
            <text x={pad.l - 6} y={y(t) + 3} textAnchor="end">
              {t}
            </text>
          </g>
        ))}
        {buckets.map((b, i) => {
          const x = pad.l + i * slot + (slot - barW) / 2;
          let acc = 0;
          return (
            <g key={b.start}>
              {hover === i && <rect className="hover-band" x={pad.l + i * slot} y={pad.t} width={slot} height={innerH} />}
              <clipPath id={`bar-${i}`}>
                <rect x={x} y={y(b.total)} width={barW} height={innerH} rx={Math.min(3, barW / 2)} />
              </clipPath>
              <g clipPath={`url(#bar-${i})`}>
                {ACTION_GROUPS.map((g) => {
                  const v = b.counts[g.key];
                  if (!v) return null;
                  const top = y(acc + v);
                  const h = y(acc) - top;
                  acc += v;
                  // 2px surface gap between stacked segments
                  return <rect key={g.key} x={x} y={top} width={barW} height={Math.max(1, h - (acc === b.total ? 0 : 2))} fill={g.color} />;
                })}
              </g>
              {i % labelEvery === 0 && (
                <text x={pad.l + i * slot + slot / 2} y={height - 6} textAnchor="middle">
                  {fmtTime(b.start).slice(0, 5)}
                </text>
              )}
              <rect
                x={pad.l + i * slot}
                y={pad.t}
                width={slot}
                height={innerH}
                fill="transparent"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              />
            </g>
          );
        })}
      </svg>
      {hovered && hover !== null && (
        <div
          className="tooltip"
          style={{ left: Math.min(width - 170, pad.l + hover * slot + slot + 6), top: 4 }}
        >
          <div className="small faint" style={{ marginBottom: 4 }}>
            {fmtTime(hovered.start)} · {hovered.total} request{hovered.total === 1 ? '' : 's'}
          </div>
          {ACTION_GROUPS.map((g) => (
            <div className="tt-row" key={g.key}>
              <span>
                <i className="dot" style={{ background: g.color, borderRadius: 2 }} />
                {g.label}
              </span>
              <b className="num">{hovered.counts[g.key]}</b>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Horizontal bars, each split by policy outcome; rows are clickable when onSelect is given. */
export function OutcomeBars({
  rows,
  onSelect,
}: {
  rows: Array<{ key: string; label: string; sub?: string; counts: Record<ActionGroup, number>; total: number }>;
  onSelect?: (key: string) => void;
}) {
  const max = Math.max(1, ...rows.map((r) => r.total));
  return (
    <div className="barlist">
      {rows.map((r) => {
        const inner = (
          <>
            <span className="trunc" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {r.label}
              {r.sub && <span className="faint small"> · {r.sub}</span>}
            </span>
            <span className="num muted">{r.total}</span>
            <span className="barlist-track" style={{ width: `${(r.total / max) * 100}%`, minWidth: 6 }} title={ACTION_GROUPS.map((g) => `${g.label}: ${r.counts[g.key]}`).join(' · ')}>
              {ACTION_GROUPS.map((g) =>
                r.counts[g.key] ? <i key={g.key} style={{ flex: r.counts[g.key], background: g.color }} /> : null,
              )}
            </span>
          </>
        );
        return onSelect ? (
          <button
            key={r.key}
            type="button"
            className="barlist-row"
            onClick={() => onSelect(r.key)}
            style={{ background: 'none', border: 0, padding: 0, textAlign: 'left', cursor: 'pointer', color: 'inherit' }}
          >
            {inner}
          </button>
        ) : (
          <div key={r.key} className="barlist-row">
            {inner}
          </div>
        );
      })}
    </div>
  );
}

/** Simple single-series horizontal bars for counts (channels, categories). */
export function CountBars({ rows, color = 'var(--secondary)' }: { rows: Array<[string, number]>; color?: string }) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return (
    <div className="barlist">
      {rows.map(([label, n]) => (
        <div key={label} className="barlist-row">
          <span>{label}</span>
          <span className="num muted">{n}</span>
          <span className="barlist-track" style={{ width: `${(n / max) * 100}%`, minWidth: 6 }}>
            <i style={{ flex: 1, background: color }} />
          </span>
        </div>
      ))}
    </div>
  );
}
