import { useCallback, useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { ShadowGate, type ReceiptSummary, type SensitiveType } from '@shadowgate/sdk';
import './styles.css';
import { getActiveConfig, nativeFetch, onConfigApplied } from './console-link.js';
import {
  COLLECTOR_BASE,
  isBroadcastCollectorMode,
  type ConsultationFormState,
  type ReplayController,
  trackAnalyticsPageView,
  trackAnalyticsFormSubmit,
  fireAdPixelStub,
  startReplayRecorder,
  captureDeliberateBookingError,
} from './vendors.js';
import { buildProbes, summariseByVendor, type CollectorRecord, type Probe, type VendorEvidence } from './evidence.js';
import { ComparisonView, VendorCard, leakTotals } from './evidence-view.js';
import {
  AppointmentStep,
  HealthStep,
  PatientStep,
  ReviewStep,
  Stepper,
  doctorFor,
  upcomingDates,
  type StepIndex,
} from './steps.js';

const STEP_PATHS = ['patient', 'appointment', 'health', 'review', 'confirmation'];
const CONSOLE_URL = 'http://127.0.0.1:3001/';

const INITIAL_FORM: ConsultationFormState = {
  name: '',
  mobile: '',
  email: '',
  dob: '',
  city: '',
  aadhaar: '',
  specialty: 'General medicine',
  consultType: 'Video',
  date: upcomingDates()[0]!.value,
  slot: '11:00',
  symptoms: '',
  duration: '1–3 days',
  medications: '',
  allergies: '',
};

/** Form values ShadowGate should track, with the category each one is. */
const TAINT_FIELDS: Array<[keyof ConsultationFormState, SensitiveType, string]> = [
  ['name', 'NAME', 'Name'],
  ['email', 'EMAIL', 'Email'],
  ['mobile', 'PHONE_IN', 'Mobile'],
  ['dob', 'DOB', 'Date of birth'],
  ['aadhaar', 'AADHAAR', 'Aadhaar'],
  ['symptoms', 'HEALTH', 'Symptoms'],
  ['medications', 'HEALTH', 'Medications'],
  ['allergies', 'HEALTH', 'Allergies'],
];

async function taintForm(form: ConsultationFormState): Promise<void> {
  await Promise.all(TAINT_FIELDS.map(([k, type]) => (form[k] ? ShadowGate.taint(form[k], type) : undefined)));
}

const probeValues = (form: ConsultationFormState) => TAINT_FIELDS.map(([k, , category]) => ({ category, value: form[k] }));

// Collector reads use the native fetch: they are the demo's own evidence queries, not third-party egress.
async function collectorLastSeq(): Promise<number> {
  const res = await nativeFetch(`${COLLECTOR_BASE}/__health`);
  return ((await res.json()) as { lastSeq?: number }).lastSeq ?? 0;
}
async function collectorRecordsAfter(seq: number): Promise<CollectorRecord[]> {
  const res = await nativeFetch(`${COLLECTOR_BASE}/__records?after=${seq}`);
  return (await res.json()) as CollectorRecord[];
}
const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

function readInitialShadowGateState(): boolean {
  return new URLSearchParams(window.location.search).get('shadowgate') !== 'off';
}

interface Comparison {
  state: 'idle' | 'running' | 'done' | 'error';
  off?: VendorEvidence[];
  on?: VendorEvidence[];
  pageViews?: { off: number; on: number };
  error?: string;
}

export function App() {
  const [step, setStep] = useState<StepIndex>(0);
  const [shadowGateOn, setShadowGateOn] = useState<boolean>(readInitialShadowGateState);
  const [form, setForm] = useState<ConsultationFormState>(INITIAL_FORM);
  const [consent, setConsent] = useState(false);
  const [bookingId, setBookingId] = useState('');
  const [receipt, setReceipt] = useState<ReceiptSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [evidence, setEvidence] = useState<{ vendors: VendorEvidence[]; protectedOn: boolean } | { error: string } | null>(null);
  const [comparison, setComparison] = useState<Comparison>({ state: 'idle' });
  const [live, setLive] = useState({ inspected: 0, cleaned: 0, blocked: 0 });
  const replayRef = useRef<ReplayController | null>(null);
  const formRef = useRef(form);
  formRef.current = form;
  const headingRef = useRef<HTMLDivElement>(null);

  // Live protection counters for this page, from the SDK's own event stream
  useEffect(
    () =>
      ShadowGate.subscribe((e) =>
        setLive((c) => ({
          inspected: c.inspected + 1,
          cleaned: c.cleaned + (['redact', 'generalise', 'drop'].includes(e.action) && e.findings.length ? 1 : 0),
          blocked: c.blocked + (e.action === 'block' ? 1 : 0),
        })),
      ),
    [],
  );

  // A console-published config re-initialises ShadowGate, which resets taint state: re-register the form
  useEffect(() => onConfigApplied(() => void taintForm(formRef.current)), []);

  // Manage ShadowGate + rrweb lifecycle when the demo toggle changes
  useEffect(() => {
    if (shadowGateOn) {
      const st = ShadowGate.getStatus() as { initialized?: boolean };
      if (!st.initialized) {
        ShadowGate.init(getActiveConfig());
        void taintForm(formRef.current);
      } else {
        ShadowGate.enable();
      }
    } else {
      ShadowGate.destroy();
    }
    replayRef.current?.stop();
    replayRef.current = startReplayRecorder(shadowGateOn);
    return () => {
      replayRef.current?.stop();
      replayRef.current = null;
    };
  }, [shadowGateOn]);

  // Analytics page_view on every step, like a real funnel
  useEffect(() => {
    void trackAnalyticsPageView(STEP_PATHS[step]!);
    headingRef.current?.querySelector('h1')?.focus();
  }, [step]);

  const toggleShadowGate = () => {
    const next = !shadowGateOn;
    const url = new URL(window.location.href);
    url.searchParams.set('shadowgate', next ? 'on' : 'off');
    window.history.replaceState({}, '', url.toString());
    setShadowGateOn(next);
  };

  const change = (field: keyof ConsultationFormState, value: string) => setForm((prev) => ({ ...prev, [field]: value }));

  const fireVendors = async (f: ConsultationFormState) => {
    await Promise.allSettled([trackAnalyticsFormSubmit(f), fireAdPixelStub(f.email, f.mobile)]);
    captureDeliberateBookingError(f);
  };

  const confirmBooking = async () => {
    setBusy(true);
    const offline = isBroadcastCollectorMode();
    const startSeq = offline ? 0 : await collectorLastSeq().catch(() => -1);

    // 1. First-party booking API (falls back in static deployments)
    let id = `CN-${Date.now()}`;
    if (!offline) {
      try {
        const res = await fetch('/api/book', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ patientName: form.name, city: form.city, specialty: form.specialty, slot: `${form.date} ${form.slot}` }),
        });
        if (res.ok) id = ((await res.json()) as { bookingId?: string }).bookingId ?? id;
      } catch {
        // keep generated id
      }
    }
    setBookingId(id);

    // 2. Third-party vendors capture what they can, as they would on a real site
    await fireVendors(form);
    await replayRef.current?.flush();

    setReceipt(shadowGateOn ? ShadowGate.receipt() : null);
    setStep(4);
    setBusy(false);

    // 3. Evidence: what the collector actually received for this booking
    if (offline || startSeq < 0) {
      setEvidence({ error: 'The local collector is not reachable, so delivery cannot be verified in this mode.' });
      return;
    }
    await sleep(700);
    try {
      const [records, probes] = await Promise.all([collectorRecordsAfter(startSeq), buildProbes(probeValues(form))]);
      setEvidence({ vendors: summariseByVendor(records, probes), protectedOn: shadowGateOn });
    } catch {
      setEvidence({ error: 'Could not read the collector records.' });
    }
  };

  /** Same vendor calls, same data: once unprotected, once protected. The collector is the judge. */
  const runComparison = useCallback(async () => {
    setComparison({ state: 'running' });
    replayRef.current?.stop();
    const f = formRef.current;
    let probes: Probe[] = [];
    try {
      probes = await buildProbes(probeValues(f));
      const results: Record<'off' | 'on', CollectorRecord[]> = { off: [], on: [] };
      for (const phase of ['off', 'on'] as const) {
        if (phase === 'off') ShadowGate.destroy();
        else {
          ShadowGate.destroy();
          ShadowGate.init(getActiveConfig());
          await taintForm(f);
        }
        const start = await collectorLastSeq();
        const recorder = startReplayRecorder(phase === 'on');
        await sleep(150);
        await fireVendors(f);
        await recorder.flush();
        recorder.stop();
        await sleep(800);
        results[phase] = await collectorRecordsAfter(start);
      }
      const views = (rs: CollectorRecord[]) => rs.filter((r) => r.path.includes('/analytics')).length;
      setComparison({
        state: 'done',
        off: summariseByVendor(results.off, probes),
        on: summariseByVendor(results.on, probes),
        pageViews: { off: views(results.off), on: views(results.on) },
      });
    } catch (err) {
      setComparison({ state: 'error', error: (err as Error).message || 'Comparison failed' });
    } finally {
      // Restore the mode the visitor chose
      if (shadowGateOn) {
        const st = ShadowGate.getStatus() as { initialized?: boolean };
        if (!st.initialized) ShadowGate.init(getActiveConfig());
        await taintForm(f);
      } else {
        ShadowGate.destroy();
      }
      replayRef.current = startReplayRecorder(shadowGateOn);
    }
  }, [shadowGateOn]);

  const reset = () => {
    setForm(INITIAL_FORM);
    setConsent(false);
    setBookingId('');
    setReceipt(null);
    setEvidence(null);
    setComparison({ state: 'idle' });
    setStep(0);
  };

  const doc = doctorFor(form.specialty);

  return (
    <>
      <header className="cn-top">
        <div className="cn-top-inner">
          <a className="cn-logo" href="/" aria-label="CareNow Health home">
            <svg viewBox="0 0 32 32" aria-hidden="true">
              <rect width="32" height="32" rx="9" fill="#0B6E6E" />
              <path d="M16 8v16M8 16h16" stroke="#fff" strokeWidth="4" strokeLinecap="round" />
            </svg>
            <span>
              CareNow Health
              <small>Doctor consultations, online</small>
            </span>
          </a>
          <span className="cn-spacer" />
          <span className="cn-nav" aria-label="Service information">
            <span>24×7 doctors</span>
            <span>Prescriptions in 30 min</span>
            <span>India-wide</span>
          </span>
        </div>
      </header>

      <div className="cn-demo" role="region" aria-label="Demo controls">
        <div className="cn-demo-inner">
          <span className="cn-demo-label">DEMO CONTROLS</span>
          <button type="button" className="cn-switch" onClick={toggleShadowGate} aria-pressed={shadowGateOn}>
            <span className="cn-switch-track" aria-hidden="true" />
            ShadowGate: {shadowGateOn ? 'On' : 'Off'}
          </button>
          <span className="cn-demo-note">
            {shadowGateOn
              ? 'Third-party traffic is inspected and cleaned before it leaves the page.'
              : 'Unprotected: analytics, ad pixel, session replay and error monitoring see everything.'}
          </span>
          <span className="cn-spacer" />
          <a href={CONSOLE_URL} target="_blank" rel="noreferrer">
            Open ShadowGate console ↗
          </a>
        </div>
      </div>

      <main className={`cn-main ${step === 4 ? 'wide' : ''}`}>
        <div ref={headingRef}>
          <Stepper current={step} />
          {step === 0 && <PatientStep form={form} onChange={change} onNext={() => setStep(1)} />}
          {step === 1 && <AppointmentStep form={form} onChange={change} onNext={() => setStep(2)} onBack={() => setStep(0)} />}
          {step === 2 && <HealthStep form={form} onChange={change} onNext={() => setStep(3)} onBack={() => setStep(1)} consent={consent} setConsent={setConsent} />}
          {step === 3 && <ReviewStep form={form} onEdit={setStep} onConfirm={() => void confirmBooking()} busy={busy} protectedOn={shadowGateOn} />}
          {step === 4 && (
            <Confirmation
              bookingId={bookingId}
              form={form}
              receipt={receipt}
              protectedOn={shadowGateOn}
              evidence={evidence}
              comparison={comparison}
              onCompare={() => void runComparison()}
              onReset={reset}
            />
          )}
        </div>

        {step < 4 && (
          <aside className="cn-side" aria-label="Booking summary">
            <section className="cn-card">
              <div className="cn-card-body">
                <div className="cn-doctor">
                  <div className="cn-avatar" aria-hidden="true">
                    {doc.doctor.split(' ').slice(1).map((n) => n[0]).join('')}
                  </div>
                  <div>
                    <b>{doc.doctor}</b>
                    <div style={{ fontSize: 13, color: 'var(--cn-ink-3)' }}>
                      {form.specialty} · {doc.note}
                    </div>
                  </div>
                </div>
                <dl className="cn-dl">
                  <dt>Consultation</dt>
                  <dd>{form.consultType}</dd>
                  <dt>When</dt>
                  <dd>
                    {upcomingDates().find((d) => d.value === form.date)?.label ?? form.date} · {form.slot}
                  </dd>
                  <dt>Fee</dt>
                  <dd>{doc.fee}</dd>
                </dl>
              </div>
            </section>
            <section className={`cn-card cn-privacy ${shadowGateOn ? '' : 'off'}`} aria-labelledby="privacy-title" aria-live="polite">
              <div className="cn-card-body">
                <h2 id="privacy-title" style={{ fontSize: 15 }}>
                  {shadowGateOn ? 'Your data is protected' : 'Protection is off'}
                </h2>
                <p style={{ fontSize: 13, color: 'var(--cn-ink-2)', margin: '4px 0 0' }}>
                  {shadowGateOn
                    ? 'ShadowGate checks every request this page sends to third parties.'
                    : 'Requests from third-party scripts on this page are not being checked.'}
                </p>
                <div className="cn-stat-row">
                  <div className="cn-stat">
                    <b>{live.inspected}</b>
                    <span>requests checked</span>
                  </div>
                  <div className="cn-stat">
                    <b>{live.cleaned}</b>
                    <span>cleaned</span>
                  </div>
                  <div className="cn-stat">
                    <b>{live.blocked}</b>
                    <span>blocked</span>
                  </div>
                </div>
              </div>
            </section>
          </aside>
        )}
      </main>
    </>
  );
}

function Confirmation({
  bookingId,
  form,
  receipt,
  protectedOn,
  evidence,
  comparison,
  onCompare,
  onReset,
}: {
  bookingId: string;
  form: ConsultationFormState;
  receipt: ReceiptSummary | null;
  protectedOn: boolean;
  evidence: { vendors: VendorEvidence[]; protectedOn: boolean } | { error: string } | null;
  comparison: Comparison;
  onCompare: () => void;
  onReset: () => void;
}) {
  const doc = doctorFor(form.specialty);
  const totals = evidence && 'vendors' in evidence ? leakTotals(evidence.vendors) : null;
  return (
    <section className="cn-card" aria-labelledby="step-heading">
      <div className="cn-card-body">
        <div className="cn-confirm-hero">
          <div className="cn-tick" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="m5 12 5 5 9-10" />
            </svg>
          </div>
          <div>
            <h1 id="step-heading" className="cn-title" tabIndex={-1}>
              Booking confirmed
            </h1>
            <p className="cn-lead">
              {doc.doctor} · {form.consultType} consultation · {form.date} at {form.slot} IST · Reference <strong>{bookingId}</strong>
            </p>
          </div>
        </div>

        <div data-carenow-receipt="true" className="cn-receipt">
          <h2 style={{ fontSize: 17 }}>Your privacy receipt</h2>
          {!protectedOn || !receipt ? (
            <p style={{ color: 'var(--cn-bad)', fontWeight: 600, margin: '8px 0 0' }}>
              ShadowGate was OFF during this booking. The analytics, ad pixel, session replay and error monitoring scripts received your form data unredacted.
            </p>
          ) : (
            <>
              <p style={{ color: 'var(--cn-ink-2)', margin: '8px 0 0' }}>
                ShadowGate inspected <strong>{receipt.totalEvents}</strong> outbound request(s) in this session without storing or displaying any of your personal values:
              </p>
              {receipt.perDestination && receipt.perDestination.length > 0 ? (
                <ul>
                  {receipt.perDestination.map((d) => (
                    <li key={d.destination}>
                      <strong>{d.label}:</strong> {d.summary}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No third-party egress recorded.</p>
              )}
            </>
          )}
        </div>

        <h2 className="cn-section-title">What third parties actually received</h2>
        <p className="cn-lead" style={{ fontSize: 14 }}>
          Read back from the local mock collector, which stands in for the vendors' servers. Your values are masked here; the collector itself holds
          exactly what was sent.
        </p>
        {!evidence ? (
          <p style={{ color: 'var(--cn-ink-3)' }} role="status">Reading collector records…</p>
        ) : 'error' in evidence ? (
          <p style={{ color: 'var(--cn-warn)' }}>{evidence.error}</p>
        ) : (
          <>
            <div className={`cn-banner ${totals!.leaks ? 'bad' : 'ok'}`} role="status">
              <span>
                <strong>{totals!.leaks ? `${totals!.leaks} personal-data leak${totals!.leaks === 1 ? '' : 's'}` : 'No personal data leaked'}</strong>{' '}
                across {totals!.requests} third-party request(s) with ShadowGate {evidence.protectedOn ? 'ON' : 'OFF'}.
              </span>
            </div>
            <div className="cn-vendors">
              {evidence.vendors.map((v) => (
                <VendorCard key={v.vendor} ev={v} />
              ))}
            </div>
          </>
        )}

        <h2 className="cn-section-title">Side-by-side: the same booking, with and without ShadowGate</h2>
        <p className="cn-lead" style={{ fontSize: 14 }}>
          Replays the same vendor calls with the same data twice, first unprotected and then with ShadowGate enforcing, and compares what the collector received.
        </p>
        <div style={{ marginTop: 12 }}>
          <button type="button" className="cn-btn cn-btn-dark" onClick={onCompare} disabled={comparison.state === 'running' || isBroadcastCollectorMode()}>
            {comparison.state === 'running' ? 'Running both passes…' : comparison.state === 'done' ? 'Run the comparison again' : 'Run side-by-side comparison'}
          </button>
        </div>
        {comparison.state === 'error' && <p style={{ color: 'var(--cn-bad)' }}>{comparison.error}</p>}
        {comparison.state === 'done' && comparison.off && comparison.on && comparison.pageViews && (
          <ComparisonView off={comparison.off} on={comparison.on} pageViews={comparison.pageViews} />
        )}

        <div className="cn-actions" style={{ marginTop: 28 }}>
          <a className="cn-btn cn-btn-secondary" href={CONSOLE_URL} target="_blank" rel="noreferrer">
            Inspect in the ShadowGate console ↗
          </a>
          <button type="button" className="cn-btn cn-btn-primary" onClick={onReset}>
            Book another consultation
          </button>
        </div>
      </div>
    </section>
  );
}

const rootEl = document.getElementById('root');
if (rootEl) {
  ReactDOM.createRoot(rootEl).render(<App />);
}
