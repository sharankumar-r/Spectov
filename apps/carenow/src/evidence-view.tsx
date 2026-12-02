import { Fragment } from 'react';
import type { VendorEvidence } from './evidence.js';

/** Render masked preview text with every ⟦TOKEN⟧ highlighted. */
function Highlighted({ text }: { text: string }) {
  const parts = text.split(/(⟦[^⟧]*⟧)/g);
  return (
    <>
      {parts.map((p, i) => (p.startsWith('⟦') ? <mark key={i}>{p}</mark> : <Fragment key={i}>{p}</Fragment>))}
    </>
  );
}

export function VendorCard({ ev }: { ev: VendorEvidence }) {
  const leakCount = ev.leaks.length;
  return (
    <article className="cn-vendor" data-vendor={ev.vendor} data-leaks={leakCount}>
      <div className="cn-vendor-head">
        <h4 style={{ margin: 0, fontSize: 15 }}>{ev.vendor}</h4>
        {ev.requests === 0 ? (
          <span className="cn-pill neutral">No requests</span>
        ) : leakCount ? (
          <span className="cn-pill bad">✕ {leakCount} leak{leakCount === 1 ? '' : 's'}</span>
        ) : (
          <span className="cn-pill ok">✓ No personal data</span>
        )}
      </div>
      <div style={{ fontSize: 12.5, color: 'var(--cn-ink-3)', marginTop: 2 }}>
        {ev.requests} request{ev.requests === 1 ? '' : 's'} received · {(ev.bytes / 1024).toFixed(1)} KB
      </div>
      {leakCount > 0 && (
        <div className="cn-leaks" aria-label={`${ev.vendor} received`}>
          {ev.leaks.map((l) => (
            <span key={`${l.category}-${l.encoding}`} className="cn-leak">
              {l.category} · {l.encoding}
            </span>
          ))}
        </div>
      )}
      {ev.preview && (
        <details style={{ marginTop: 8 }} open={leakCount > 0}>
          <summary style={{ fontSize: 12.5, cursor: 'pointer', color: 'var(--cn-ink-2)' }}>What the collector recorded (personal values masked)</summary>
          <pre className="cn-pre" style={{ marginTop: 6 }}>
            <Highlighted text={ev.preview} />
          </pre>
        </details>
      )}
    </article>
  );
}

export function leakTotals(vendors: VendorEvidence[]) {
  return {
    leaks: vendors.reduce((n, v) => n + v.leaks.length, 0),
    vendorsLeaking: vendors.filter((v) => v.leaks.length > 0).length,
    categories: Array.from(new Set(vendors.flatMap((v) => v.leaks.map((l) => l.category)))),
    requests: vendors.reduce((n, v) => n + v.requests, 0),
  };
}

export function ComparisonView({ off, on, pageViews }: { off: VendorEvidence[]; on: VendorEvidence[]; pageViews: { off: number; on: number } }) {
  const a = leakTotals(off);
  const b = leakTotals(on);
  return (
    <div className="cn-compare" data-testid="comparison">
      <section className="cn-compare-col off" aria-labelledby="cmp-off">
        <h3 id="cmp-off">
          <span className="cn-pill bad">OFF</span> Without ShadowGate
        </h3>
        <div className="cn-big" style={{ color: 'var(--cn-bad)' }} data-testid="leaks-off">
          {a.leaks}
        </div>
        <div style={{ fontSize: 14, color: 'var(--cn-ink-2)' }}>
          personal-data leaks to {a.vendorsLeaking} of 4 vendors{a.categories.length ? `: ${a.categories.join(', ')}` : ''}
        </div>
        <div style={{ fontSize: 13, color: 'var(--cn-ink-3)', marginTop: 4 }}>{a.requests} requests · {pageViews.off} analytics events delivered</div>
        {off.map((v) => (
          <VendorCard key={v.vendor} ev={v} />
        ))}
      </section>
      <section className="cn-compare-col on" aria-labelledby="cmp-on">
        <h3 id="cmp-on">
          <span className="cn-pill ok">ON</span> With ShadowGate
        </h3>
        <div className="cn-big" style={{ color: 'var(--cn-ok)' }} data-testid="leaks-on">
          {b.leaks}
        </div>
        <div style={{ fontSize: 14, color: 'var(--cn-ink-2)' }}>
          personal-data leaks{b.categories.length ? `: ${b.categories.join(', ')}` : ', with the same user action and the same vendors'}
        </div>
        <div style={{ fontSize: 13, color: 'var(--cn-ink-3)', marginTop: 4 }}>{b.requests} requests · {pageViews.on} analytics events still delivered</div>
        {on.map((v) => (
          <VendorCard key={v.vendor} ev={v} />
        ))}
      </section>
    </div>
  );
}
