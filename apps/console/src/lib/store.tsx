import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  api,
  collectorBase,
  type ConfigOverride,
  type ConsoleEvent,
  type RecordMeta,
  type RunState,
  type Sensor,
} from './api.js';

export type Connection = 'connecting' | 'live' | 'offline';

interface ConsoleState {
  connection: Connection;
  events: ConsoleEvent[];
  freshIds: Set<string>;
  sensors: Sensor[];
  override: ConfigOverride | null;
  run: RunState | null;
  records: RecordMeta[];
  now: number;
  refresh: () => Promise<void>;
}

const Ctx = createContext<ConsoleState | null>(null);
const MAX_EVENTS = 2000;
const MAX_RECORDS = 1000;

/**
 * Single live data source for the console: loads snapshots from the collector, then applies
 * Server-Sent Events. Reconnects re-load the snapshot so nothing is missed.
 */
export function ConsoleProvider({ children }: { children: ReactNode }) {
  const [connection, setConnection] = useState<Connection>('connecting');
  const [events, setEvents] = useState<ConsoleEvent[]>([]);
  const [freshIds, setFreshIds] = useState<Set<string>>(new Set());
  const [sensors, setSensors] = useState<Record<string, Sensor>>({});
  const [override, setOverride] = useState<ConfigOverride | null>(null);
  const [run, setRun] = useState<RunState | null>(null);
  const [records, setRecords] = useState<RecordMeta[]>([]);
  const [now, setNow] = useState(Date.now());
  const freshTimer = useRef<number | null>(null);

  const refresh = useCallback(async () => {
    const [ledger, sensorList, cfg, runState, recs] = await Promise.all([
      api.ledger(),
      api.sensors(),
      api.config(),
      api.runStatus(),
      api.recordsMeta(),
    ]);
    setEvents(ledger.slice(-MAX_EVENTS));
    setSensors(Object.fromEntries(sensorList.map((s) => [s.sensorId, s])));
    setOverride(cfg);
    setRun(runState);
    setRecords(recs);
  }, []);

  useEffect(() => {
    let closed = false;
    const source = new EventSource(`${collectorBase()}/__stream`);
    const on = <T,>(type: string, fn: (data: T) => void) =>
      source.addEventListener(type, (e) => fn(JSON.parse((e as MessageEvent<string>).data) as T));

    source.onopen = () => {
      refresh()
        .then(() => !closed && setConnection('live'))
        .catch(() => !closed && setConnection('offline'));
    };
    // EventSource retries on its own; onopen flips back to live and re-syncs the snapshot.
    source.onerror = () => {
      if (!closed) setConnection('offline');
    };

    on<ConsoleEvent>('ledger', (ev) => {
      setEvents((prev) => (prev.some((p) => p.id === ev.id) ? prev : [...prev, ev].slice(-MAX_EVENTS)));
      setFreshIds((prev) => new Set(prev).add(ev.id));
      if (freshTimer.current) window.clearTimeout(freshTimer.current);
      freshTimer.current = window.setTimeout(() => setFreshIds(new Set()), 1800);
    });
    on('ledger-reset', () => setEvents([]));
    on<Sensor>('sensor', (s) => setSensors((prev) => ({ ...prev, [s.sensorId]: s })));
    on<ConfigOverride>('config', setOverride);
    on<RunState>('run', (r) =>
      // Stream frames carry only the log tail; keep the longer log we already have.
      setRun((prev) => ({ ...r, log: prev && prev.startedAt === r.startedAt && prev.log.length > r.log.length ? mergeLog(prev.log, r.log) : r.log })),
    );
    on<RecordMeta>('record', (r) => setRecords((prev) => [...prev, r].slice(-MAX_RECORDS)));
    on('records-reset', () => setRecords([]));

    const tick = window.setInterval(() => setNow(Date.now()), 2000);
    return () => {
      closed = true;
      source.close();
      window.clearInterval(tick);
    };
  }, [refresh]);

  const sensorList = useMemo(
    () =>
      Object.values(sensors)
        .map((s) => ({ ...s, online: now - s.lastSeen < 8000 }))
        .sort((a, b) => b.lastSeen - a.lastSeen),
    [sensors, now],
  );

  const value = useMemo(
    () => ({ connection, events, freshIds, sensors: sensorList, override, run, records, now, refresh }),
    [connection, events, freshIds, sensorList, override, run, records, now, refresh],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

function mergeLog(prev: string[], tail: string[]): string[] {
  // Append only the lines of the tail that are new
  for (let overlap = Math.min(prev.length, tail.length); overlap > 0; overlap--) {
    if (prev.slice(-overlap).join('\n') === tail.slice(0, overlap).join('\n')) {
      return [...prev, ...tail.slice(overlap)].slice(-400);
    }
  }
  return [...prev, ...tail].slice(-400);
}

export function useConsole(): ConsoleState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useConsole must be used inside ConsoleProvider');
  return ctx;
}

/** The config the demo is actually enforcing: the console's published override, else what sensors report. */
export function useEffectiveConfig() {
  const { override, sensors } = useConsole();
  const reported = sensors.find((s) => s.config)?.config ?? null;
  return {
    config: override?.config ?? reported,
    source: override?.config ? ('override' as const) : reported ? ('sensor' as const) : ('none' as const),
    reported,
  };
}

/** Runs an async loader with loading / error / data states. */
export function useAsync<T>(loader: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ loading: boolean; error: string | null; data: T | null }>({
    loading: true,
    error: null,
    data: null,
  });
  const reload = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: null }));
    loader()
      .then((data) => setState({ loading: false, error: null, data }))
      .catch((err: Error) => setState({ loading: false, error: err.message, data: null }));
  }, deps);
  useEffect(reload, [reload]);
  return { ...state, reload };
}
