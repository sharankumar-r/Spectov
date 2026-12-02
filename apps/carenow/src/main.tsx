import React, { useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { ShadowGate, type ReceiptSummary } from '@shadowgate/sdk';
import { CARENOW_SHADOWGATE_CONFIG } from './shadowgate-config.js';
import {
  type ConsultationFormState,
  type ReplayController,
  trackAnalyticsPageView,
  trackAnalyticsFormSubmit,
  fireAdPixelStub,
  startReplayRecorder,
  captureDeliberateBookingError,
} from './vendors.js';

type Step = 'book' | 'confirm' | 'done';

const INITIAL_FORM: ConsultationFormState = {
  name: '',
  mobile: '',
  email: '',
  dob: '',
  city: '',
  symptoms: '',
  aadhaar: '',
};

function readInitialShadowGateState(): boolean {
  const param = new URLSearchParams(window.location.search).get('shadowgate');
  return param !== 'off';
}

export function App() {
  const [step, setStep] = useState<Step>('book');
  const [shadowGateOn, setShadowGateOn] = useState<boolean>(readInitialShadowGateState);
  const [form, setForm] = useState<ConsultationFormState>(INITIAL_FORM);
  const [bookingId, setBookingId] = useState<string>('');
  const [receipt, setReceipt] = useState<ReceiptSummary | null>(null);
  const replayRef = useRef<ReplayController | null>(null);

  // Manage ShadowGate + rrweb lifecycle cleanly when top-bar toggle changes
  useEffect(() => {
    if (shadowGateOn) {
      const st = ShadowGate.getStatus() as { initialized?: boolean };
      if (!st.initialized) {
        ShadowGate.init(CARENOW_SHADOWGATE_CONFIG);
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

  // Send analytics page_view telemetry on step transitions
  useEffect(() => {
    void trackAnalyticsPageView(step);
  }, [step]);

  const handleToggleShadowGate = () => {
    const nextState = !shadowGateOn;
    const url = new URL(window.location.href);
    url.searchParams.set('shadowgate', nextState ? 'on' : 'off');
    window.history.replaceState({}, '', url.toString());
    setShadowGateOn(nextState);
  };

  const handleFieldChange = (field: keyof ConsultationFormState, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleBookContinue = (e: React.FormEvent) => {
    e.preventDefault();
    setStep('confirm');
  };

  const handleConfirmBooking = async () => {
    // 1. Authorized first-party booking API request (falls back seamlessly in static/Vercel deployment)
    if (window.location.hostname !== '127.0.0.1' && window.location.hostname !== 'localhost') {
      setBookingId(`CN-${Date.now()}`);
    } else {
      try {
        const apiRes = await fetch('/api/book', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            patientName: form.name,
            city: form.city,
            slot: 'Next Available Telehealth Slot',
          }),
        });
        if (apiRes.ok) {
          const data = (await apiRes.json()) as { bookingId?: string };
          setBookingId(data.bookingId || `CN-${Date.now()}`);
        } else {
          setBookingId(`CN-${Date.now()}`);
        }
      } catch {
        setBookingId(`CN-${Date.now()}`);
      }
    }

    // 2. Third-party vendors attempting to capture consultation form data
    await Promise.allSettled([
      trackAnalyticsFormSubmit(form),
      fireAdPixelStub(form.email, form.mobile),
    ]);

    captureDeliberateBookingError(form);
    await replayRef.current?.flush();

    if (shadowGateOn) {
      setReceipt(ShadowGate.receipt());
    } else {
      setReceipt(null);
    }

    setStep('done');
  };

  const handleResetDemo = () => {
    setForm(INITIAL_FORM);
    setBookingId('');
    setReceipt(null);
    setStep('book');
  };

  return (
    <div style={{ minHeight: '100vh', backgroundColor: '#f8fafc', color: '#0f172a', fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif' }}>
      <style>{`
        .cn-focus:focus-visible {
          outline: 3px solid #1d4ed8;
          outline-offset: 2px;
        }
        .cn-input {
          width: 100%;
          box-sizing: border-box;
          padding: 10px 12px;
          border: 1px solid #475569;
          border-radius: 6px;
          font-size: 15px;
          color: #0f172a;
          background-color: #ffffff;
        }
        .cn-btn-primary {
          background-color: #1d4ed8;
          color: #ffffff;
          border: none;
          border-radius: 6px;
          padding: 11px 20px;
          font-size: 15px;
          font-weight: 600;
          cursor: pointer;
        }
        .cn-btn-secondary {
          background-color: #ffffff;
          color: #0f172a;
          border: 2px solid #334155;
          border-radius: 6px;
          padding: 10px 18px;
          font-size: 15px;
          font-weight: 600;
          cursor: pointer;
        }
      `}</style>

      <header style={{ backgroundColor: '#0f172a', color: '#ffffff', padding: '14px 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <span style={{ fontSize: '20px', fontWeight: 700, letterSpacing: '-0.01em' }}>CareNow Health</span>
          <span style={{ marginLeft: '10px', fontSize: '13px', color: '#e2e8f0' }}>India Telehealth Consultation</span>
        </div>

        <button
          type="button"
          onClick={handleToggleShadowGate}
          className="cn-focus"
          aria-pressed={shadowGateOn}
          style={{
            backgroundColor: shadowGateOn ? '#065f46' : '#991b1b',
            color: '#ffffff',
            border: '2px solid #ffffff',
            borderRadius: '6px',
            padding: '8px 16px',
            fontSize: '14px',
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          ShadowGate: {shadowGateOn ? 'On' : 'Off'}
        </button>
      </header>

      <main style={{ maxWidth: '720px', margin: '32px auto', padding: '0 20px 80px' }}>
        <nav aria-label="Booking progress" style={{ marginBottom: '24px', display: 'flex', gap: '12px', fontSize: '14px' }}>
          <span style={{ fontWeight: step === 'book' ? 700 : 400, color: step === 'book' ? '#1d4ed8' : '#334155' }}>
            1. Book Consultation
          </span>
          <span aria-hidden="true">→</span>
          <span style={{ fontWeight: step === 'confirm' ? 700 : 400, color: step === 'confirm' ? '#1d4ed8' : '#334155' }}>
            2. Confirm
          </span>
          <span aria-hidden="true">→</span>
          <span style={{ fontWeight: step === 'done' ? 700 : 400, color: step === 'done' ? '#1d4ed8' : '#334155' }}>
            3. Done
          </span>
        </nav>

        {step === 'book' && (
          <section aria-labelledby="book-heading" style={{ backgroundColor: '#ffffff', padding: '28px', borderRadius: '10px', border: '1px solid #cbd5e1', boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}>
            <h1 id="book-heading" style={{ marginTop: 0, fontSize: '24px', color: '#0f172a' }}>
              Book a consultation
            </h1>
            <p style={{ color: '#334155', marginBottom: '20px' }}>
              Schedule an online doctor visit. Enter synthetic test patient details below.
            </p>

            <form onSubmit={handleBookContinue} style={{ display: 'grid', gap: '16px' }}>
              <div>
                <label htmlFor="cn-name" style={{ display: 'block', fontWeight: 600, marginBottom: '6px' }}>
                  Full Name
                </label>
                <input
                  id="cn-name"
                  name="fullname"
                  type="text"
                  autoComplete="name"
                  required
                  value={form.name}
                  onChange={(e) => handleFieldChange('name', e.target.value)}
                  className="cn-input cn-focus"
                  placeholder="e.g., Ananya Rao"
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                <div>
                  <label htmlFor="cn-mobile" style={{ display: 'block', fontWeight: 600, marginBottom: '6px' }}>
                    Mobile Number
                  </label>
                  <input
                    id="cn-mobile"
                    name="mobile"
                    type="tel"
                    autoComplete="tel"
                    required
                    value={form.mobile}
                    onChange={(e) => handleFieldChange('mobile', e.target.value)}
                    className="cn-input cn-focus"
                    placeholder="+91 9876543210"
                  />
                </div>

                <div>
                  <label htmlFor="cn-email" style={{ display: 'block', fontWeight: 600, marginBottom: '6px' }}>
                    Email Address
                  </label>
                  <input
                    id="cn-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    required
                    value={form.email}
                    onChange={(e) => handleFieldChange('email', e.target.value)}
                    className="cn-input cn-focus"
                    placeholder="patient@example.com"
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                <div>
                  <label htmlFor="cn-dob" style={{ display: 'block', fontWeight: 600, marginBottom: '6px' }}>
                    Date of Birth
                  </label>
                  <input
                    id="cn-dob"
                    name="dob"
                    type="text"
                    autoComplete="bday"
                    required
                    value={form.dob}
                    onChange={(e) => handleFieldChange('dob', e.target.value)}
                    className="cn-input cn-focus"
                    placeholder="DD/MM/YYYY"
                  />
                </div>

                <div>
                  <label htmlFor="cn-city" style={{ display: 'block', fontWeight: 600, marginBottom: '6px' }}>
                    City
                  </label>
                  <input
                    id="cn-city"
                    name="city"
                    type="text"
                    required
                    value={form.city}
                    onChange={(e) => handleFieldChange('city', e.target.value)}
                    className="cn-input cn-focus"
                    placeholder="Bengaluru"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="cn-symptoms" style={{ display: 'block', fontWeight: 600, marginBottom: '6px' }}>
                  Symptoms (free text)
                </label>
                <textarea
                  id="cn-symptoms"
                  name="symptoms"
                  rows={3}
                  required
                  value={form.symptoms}
                  onChange={(e) => handleFieldChange('symptoms', e.target.value)}
                  className="cn-input cn-focus"
                  placeholder="Describe your symptoms or reason for visit"
                />
              </div>

              <div>
                <label htmlFor="cn-aadhaar" style={{ display: 'block', fontWeight: 600, marginBottom: '6px' }}>
                  Aadhaar Number (optional for cashless insurance)
                </label>
                <input
                  id="cn-aadhaar"
                  name="aadhaar"
                  type="text"
                  value={form.aadhaar}
                  onChange={(e) => handleFieldChange('aadhaar', e.target.value)}
                  className="cn-input cn-focus"
                  placeholder="12-digit Aadhaar (optional)"
                />
              </div>

              <div style={{ marginTop: '8px' }}>
                <button type="submit" className="cn-btn-primary cn-focus">
                  Continue to Confirm
                </button>
              </div>
            </form>
          </section>
        )}

        {step === 'confirm' && (
          <section aria-labelledby="confirm-heading" style={{ backgroundColor: '#ffffff', padding: '28px', borderRadius: '10px', border: '1px solid #cbd5e1' }}>
            <h1 id="confirm-heading" style={{ marginTop: 0, fontSize: '24px', color: '#0f172a' }}>
              Confirm consultation
            </h1>
            <p style={{ color: '#334155' }}>Please review your telehealth appointment details before booking.</p>

            <dl style={{ display: 'grid', gridTemplateColumns: '160px 1fr', rowGap: '10px', columnGap: '12px', margin: '20px 0', backgroundColor: '#f1f5f9', padding: '16px', borderRadius: '8px' }}>
              <dt style={{ fontWeight: 700 }}>Patient Name</dt>
              <dd style={{ margin: 0 }}>{form.name}</dd>
              <dt style={{ fontWeight: 700 }}>City</dt>
              <dd style={{ margin: 0 }}>{form.city}</dd>
              <dt style={{ fontWeight: 700 }}>Mobile</dt>
              <dd style={{ margin: 0 }}>{form.mobile}</dd>
              <dt style={{ fontWeight: 700 }}>Email</dt>
              <dd style={{ margin: 0 }}>{form.email}</dd>
              <dt style={{ fontWeight: 700 }}>Date of Birth</dt>
              <dd style={{ margin: 0 }}>{form.dob}</dd>
              <dt style={{ fontWeight: 700 }}>Insurance ID</dt>
              <dd style={{ margin: 0 }}>{form.aadhaar ? 'Provided' : 'Not provided'}</dd>
            </dl>

            <div style={{ display: 'flex', gap: '12px' }}>
              <button type="button" onClick={() => setStep('book')} className="cn-btn-secondary cn-focus">
                Back to Edit
              </button>
              <button type="button" onClick={() => void handleConfirmBooking()} className="cn-btn-primary cn-focus">
                Confirm Booking
              </button>
            </div>
          </section>
        )}

        {step === 'done' && (
          <section aria-labelledby="done-heading" style={{ backgroundColor: '#ffffff', padding: '28px', borderRadius: '10px', border: '1px solid #cbd5e1' }}>
            <h1 id="done-heading" style={{ marginTop: 0, fontSize: '24px', color: '#065f46' }}>
              Booking confirmed
            </h1>
            <p style={{ color: '#0f172a' }}>
              Appointment Reference: <strong>{bookingId}</strong>
            </p>

            <div data-carenow-receipt="true" style={{ marginTop: '24px', padding: '20px', backgroundColor: '#f8fafc', border: '1px solid #94a3b8', borderRadius: '8px' }}>
              <h2 style={{ marginTop: 0, fontSize: '18px', color: '#0f172a' }}>
                Your Privacy Receipt
              </h2>

              {!shadowGateOn || !receipt ? (
                <p style={{ color: '#991b1b', fontWeight: 600 }}>
                  ShadowGate was OFF during this session. Third-party Analytics, Ad Pixel Stub, Session Replay, and Sentry received your consultation form data unredacted.
                </p>
              ) : (
                <>
                  <p style={{ color: '#334155', marginBottom: '12px' }}>
                    ShadowGate inspected <strong>{receipt.totalEvents}</strong> outbound network request(s) across your browser session without persisting or displaying any raw personal values:
                  </p>
                  {receipt.perDestination && receipt.perDestination.length > 0 ? (
                    <ul style={{ paddingLeft: '20px', margin: 0, display: 'grid', gap: '8px' }}>
                      {receipt.perDestination.map((dest) => (
                        <li key={dest.destination} style={{ color: '#0f172a' }}>
                          <strong>{dest.label}:</strong> {dest.summary}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p>No third-party egress recorded.</p>
                  )}
                </>
              )}
            </div>

            <div style={{ marginTop: '20px' }}>
              <button type="button" onClick={handleResetDemo} className="cn-btn-secondary cn-focus">
                Book Another Consultation
              </button>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

const rootEl = document.getElementById('root');
if (rootEl) {
  ReactDOM.createRoot(rootEl).render(<App />);
}
