import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BrandMark, Icon, type IconName } from './icons.js';
import { useConsole, type Connection } from '../lib/store.js';
import { href } from '../lib/router.js';
import { fmtAgo } from '../lib/format.js';
import { ACTION_LABEL, TYPE_LABEL, splitDestination, typesOf } from '../lib/derive.js';
import { collectorBase } from '../lib/api.js';

export interface NavItem {
  path: string;
  label: string;
  icon: IconName;
}

export const NAV: Array<{ group: string; items: NavItem[] }> = [
  { group: 'OVERVIEW', items: [{ path: 'overview', label: 'Command Centre', icon: 'gauge' }] },
  {
    group: 'MONITOR',
    items: [
      { path: 'egress', label: 'Live Egress', icon: 'activity' },
      { path: 'taint', label: 'Taint Explorer', icon: 'gitBranch' },
      { path: 'destinations', label: 'Destinations', icon: 'globe' },
      { path: 'ledger', label: 'Privacy Ledger', icon: 'book' },
    ],
  },
  {
    group: 'PROTECT',
    items: [
      { path: 'policies', label: 'Policies', icon: 'shieldCheck' },
      { path: 'detection', label: 'Detection', icon: 'scan' },
      { path: 'configuration', label: 'Configuration', icon: 'sliders' },
    ],
  },
  {
    group: 'EVALUATE',
    items: [
      { path: 'bench', label: 'ShadowBench', icon: 'flask' },
      { path: 'scenarios', label: 'Test Scenarios', icon: 'list' },
      { path: 'reports', label: 'Reports', icon: 'fileText' },
    ],
  },
  {
    group: 'SYSTEM',
    items: [
      { path: 'sdk', label: 'SDK Integration', icon: 'code' },
      { path: 'docs', label: 'Documentation', icon: 'book' },
      { path: 'settings', label: 'Settings', icon: 'settings' },
    ],
  },
];

export const ALL_NAV = NAV.flatMap((g) => g.items);

const CONNECTION_TEXT: Record<Connection, string> = {
  live: 'Streaming',
  connecting: 'Connecting…',
  offline: 'Collector offline',
};

export function Shell({ path, children }: { path: string; children: ReactNode }) {
  const { connection, sensors, events, now } = useConsole();
  const [navOpen, setNavOpen] = useState(false);
  const current = ALL_NAV.find((n) => n.path === path);
  const online = sensors.filter((s) => s.online);
  const mode = online[0]?.status.enabled ? String(online[0].status.mode ?? 'unknown') : online.length ? 'disabled' : '—';

  useEffect(() => setNavOpen(false), [path]);

  return (
    <div className={`app ${navOpen ? 'nav-open' : ''}`}>
      <aside className="sidebar" aria-label="Primary">
        <div className="brand">
          <BrandMark />
          <div>
            <div className="brand-name">SHADOWGATE</div>
            <div className="brand-tag">Privacy infrastructure</div>
          </div>
        </div>
        <nav className="nav">
          {NAV.map((g) => (
            <div className="nav-group" key={g.group}>
              <div className="nav-label">{g.group}</div>
              {g.items.map((item) => (
                <a key={item.path} className="nav-link" href={href(item.path)} aria-current={item.path === path ? 'page' : undefined}>
                  <Icon name={item.icon} />
                  {item.label}
                  {item.path === 'egress' && events.length > 0 && <span className="nav-count">{events.length}</span>}
                </a>
              ))}
            </div>
          ))}
        </nav>
        <div className="sys-status" aria-label="System status">
          <div className="sys-row">
            <span className="row" style={{ gap: 6 }}>
              <span className={`dot ${connection === 'live' ? 'dot-live' : connection === 'connecting' ? 'dot-warn' : 'dot-bad'}`} />
              Collector
            </span>
            <span>{CONNECTION_TEXT[connection]}</span>
          </div>
          <div className="sys-row">
            <span>Sensors online</span>
            <span className="num">{online.length}</span>
          </div>
          <div className="sys-row">
            <span>Enforcement</span>
            <span>{mode}</span>
          </div>
          <div className="sys-row">
            <span>Last event</span>
            <span>{events.length ? fmtAgo(events[events.length - 1]!.ts, now) : '—'}</span>
          </div>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <button type="button" className="btn btn-ghost icon-btn menu-btn" aria-label="Open navigation" onClick={() => setNavOpen((o) => !o)}>
            <Icon name="menu" />
          </button>
          <span className="topbar-crumb hide-sm">{NAV.find((g) => current && g.items.includes(current))?.group ?? ''}</span>
          <span className="topbar-crumb hide-sm">/</span>
          <span className="topbar-title">{current?.label ?? 'Not found'}</span>
          <span className="topbar-spacer" />
          <span className="badge hide-sm" title={`Collector: ${collectorBase()}`}>
            <Icon name="cpu" size={11} /> Local · {new URL(collectorBase()).host}
          </span>
          <MonitoringPill />
          <Notifications />
          <a className="btn btn-ghost icon-btn" href={href('settings')} aria-label="Settings and operator profile" title="Local operator · Settings">
            <Icon name="user" />
          </a>
        </header>
        <main className="content" id="main">
          {children}
        </main>
      </div>
    </div>
  );
}

function MonitoringPill() {
  const { connection, sensors } = useConsole();
  const online = sensors.filter((s) => s.online);
  const enforcing = online.some((s) => s.status.enabled && s.status.mode === 'enforce');
  const monitoring = online.some((s) => s.status.enabled);
  let tone = 'badge-danger';
  let text = 'No protected pages';
  if (connection !== 'live') text = CONNECTION_TEXT[connection];
  else if (enforcing) [tone, text] = ['badge-success', 'Enforcing'];
  else if (monitoring) [tone, text] = ['badge-warning', 'Monitor only'];
  else if (online.length) [tone, text] = ['badge-warning', 'Protection off'];
  return (
    <span className={`badge ${tone}`} role="status">
      <span className={`dot ${tone === 'badge-success' ? 'dot-live' : tone === 'badge-warning' ? 'dot-warn' : 'dot-bad'}`} />
      {text}
    </span>
  );
}

const SEEN_KEY = 'sg.console.notificationsSeen';

function Notifications() {
  const { events, now } = useConsole();
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(() => Number(localStorage.getItem(SEEN_KEY) ?? 0));
  const ref = useRef<HTMLDivElement>(null);
  const alerts = useMemo(
    () => events.filter((e) => e.findings.length > 0 && e.action !== 'allow').slice(-30).reverse(),
    [events],
  );
  const unseen = alerts.filter((e) => e.ts > seen).length;

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const toggle = () => {
    if (!open) {
      const t = Date.now();
      localStorage.setItem(SEEN_KEY, String(t));
      setSeen(t);
    }
    setOpen((o) => !o);
  };

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button type="button" className="btn btn-ghost icon-btn" aria-label={`Notifications (${unseen} new)`} aria-expanded={open} onClick={toggle}>
        <Icon name="bell" />
        {unseen > 0 && (
          <span className="badge badge-danger" style={{ position: 'absolute', top: -2, right: -4, height: 16, padding: '0 5px', fontSize: 10 }}>
            {unseen}
          </span>
        )}
      </button>
      {open && (
        <div className="popover" role="dialog" aria-label="Notifications">
          <div className="card-head">
            <h3>Protection events</h3>
            <a className="small" href={href('ledger')} onClick={() => setOpen(false)}>
              Open ledger
            </a>
          </div>
          {alerts.length === 0 ? (
            <div className="empty small">No sensitive data has been intercepted yet.</div>
          ) : (
            alerts.map((e) => (
              <a
                key={e.id}
                href={href('egress', { event: e.id })}
                onClick={() => setOpen(false)}
                style={{ display: 'block', padding: '10px 14px', borderBottom: '1px solid var(--border)', color: 'inherit', textDecoration: 'none' }}
              >
                <div className="row small" style={{ justifyContent: 'space-between' }}>
                  <b>{ACTION_LABEL[e.action]}</b>
                  <span className="faint">{fmtAgo(e.ts, now)}</span>
                </div>
                <div className="small muted">
                  {typesOf(e).map((t) => TYPE_LABEL[t] ?? t).join(', ')} → {splitDestination(e.destination).path}
                </div>
              </a>
            ))
          )}
        </div>
      )}
    </div>
  );
}
