import type { FormEvent, ReactNode } from 'react';
import type { ConsultationFormState } from './vendors.js';

export const STEPS = ['Patient', 'Appointment', 'Health', 'Review', 'Confirmation'] as const;
export type StepIndex = 0 | 1 | 2 | 3 | 4;

export const SPECIALTIES = [
  { id: 'General medicine', doctor: 'Dr. Meera Iyer', note: 'MBBS, MD · 12 yrs', fee: '₹499' },
  { id: 'Cardiology', doctor: 'Dr. Arjun Menon', note: 'DM Cardiology · 15 yrs', fee: '₹899' },
  { id: 'Dermatology', doctor: 'Dr. Kavya Shah', note: 'MD Dermatology · 9 yrs', fee: '₹699' },
  { id: 'Paediatrics', doctor: 'Dr. Rohan Das', note: 'MD Paediatrics · 11 yrs', fee: '₹599' },
  { id: 'Mental health', doctor: 'Dr. Nisha Kapoor', note: 'MD Psychiatry · 10 yrs', fee: '₹799' },
];
export const SLOTS = ['09:30', '11:00', '14:15', '16:45', '18:30'];
export const CONSULT_TYPES = [
  { id: 'Video', note: 'Face-to-face on your phone' },
  { id: 'Audio', note: 'Voice call only' },
  { id: 'Chat', note: 'Text with attachments' },
];

export function upcomingDates(n = 5): Array<{ value: string; label: string }> {
  return Array.from({ length: n }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() + i + 1);
    return {
      value: d.toISOString().slice(0, 10),
      label: d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }),
    };
  });
}

export function doctorFor(specialty: string) {
  return SPECIALTIES.find((s) => s.id === specialty) ?? SPECIALTIES[0]!;
}

export function Stepper({ current }: { current: StepIndex }) {
  return (
    <ol className="cn-steps" aria-label="Booking progress">
      {STEPS.map((label, i) => (
        <li key={label} className="cn-step" data-state={i < current ? 'done' : i === current ? 'current' : 'todo'} aria-current={i === current ? 'step' : undefined}>
          <b aria-hidden="true">{i < current ? '✓' : i + 1}</b>
          <span>{label}</span>
        </li>
      ))}
    </ol>
  );
}

function Field({ id, label, hint, sensitive, children }: { id: string; label: string; hint?: string; sensitive?: boolean; children: ReactNode }) {
  return (
    <div className="cn-field">
      <label htmlFor={id}>
        {label}
        {sensitive && <span className="cn-sensitive" aria-hidden="true">personal data</span>}
      </label>
      {children}
      {hint && <span className="cn-hint" id={`${id}-hint`}>{hint}</span>}
    </div>
  );
}

type Change = (field: keyof ConsultationFormState, value: string) => void;

function StepShell({ eyebrow, title, lead, children }: { eyebrow: string; title: string; lead: string; children: ReactNode }) {
  return (
    <section className="cn-card" aria-labelledby="step-heading">
      <div className="cn-card-body">
        <div className="cn-eyebrow">{eyebrow}</div>
        <h1 id="step-heading" className="cn-title" tabIndex={-1}>
          {title}
        </h1>
        <p className="cn-lead">{lead}</p>
        {children}
      </div>
    </section>
  );
}

export function PatientStep({ form, onChange, onNext }: { form: ConsultationFormState; onChange: Change; onNext: () => void }) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onNext();
  };
  return (
    <StepShell eyebrow="Step 1 of 5" title="Patient details" lead="Who is the consultation for? Use synthetic test details only. This is a demonstration site.">
      <form className="cn-form" onSubmit={submit}>
        <Field id="cn-name" label="Full name" sensitive>
          <input id="cn-name" name="fullname" className="cn-input" autoComplete="name" required value={form.name} onChange={(e) => onChange('name', e.target.value)} placeholder="e.g. Ananya Rao" />
        </Field>
        <div className="cn-row">
          <Field id="cn-email" label="Email address" sensitive hint="We send your prescription here.">
            <input id="cn-email" name="email" type="email" className="cn-input" autoComplete="email" required value={form.email} onChange={(e) => onChange('email', e.target.value)} placeholder="patient@example.com" aria-describedby="cn-email-hint" />
          </Field>
          <Field id="cn-mobile" label="Mobile number" sensitive hint="For the doctor's call-back.">
            <input id="cn-mobile" name="mobile" type="tel" className="cn-input" autoComplete="tel" required value={form.mobile} onChange={(e) => onChange('mobile', e.target.value)} placeholder="+91 98765 43210" aria-describedby="cn-mobile-hint" />
          </Field>
        </div>
        <div className="cn-row">
          <Field id="cn-dob" label="Date of birth" sensitive>
            <input id="cn-dob" name="dob" className="cn-input" autoComplete="bday" required value={form.dob} onChange={(e) => onChange('dob', e.target.value)} placeholder="DD/MM/YYYY" />
          </Field>
          <Field id="cn-city" label="City">
            <input id="cn-city" name="city" className="cn-input" autoComplete="address-level2" required value={form.city} onChange={(e) => onChange('city', e.target.value)} placeholder="Bengaluru" />
          </Field>
        </div>
        <Field id="cn-aadhaar" label="Aadhaar number (optional)" sensitive hint="Only needed for cashless insurance claims.">
          <input id="cn-aadhaar" name="aadhaar" className="cn-input" inputMode="numeric" value={form.aadhaar} onChange={(e) => onChange('aadhaar', e.target.value)} placeholder="12-digit Aadhaar" aria-describedby="cn-aadhaar-hint" />
        </Field>
        <div className="cn-actions">
          <span />
          <button type="submit" className="cn-btn cn-btn-primary">
            Continue to appointment →
          </button>
        </div>
      </form>
    </StepShell>
  );
}

export function AppointmentStep({ form, onChange, onNext, onBack }: { form: ConsultationFormState; onChange: Change; onNext: () => void; onBack: () => void }) {
  const dates = upcomingDates();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onNext();
  };
  return (
    <StepShell eyebrow="Step 2 of 5" title="Appointment details" lead="Choose a specialty, how you'd like to consult, and a time that suits you.">
      <form className="cn-form" onSubmit={submit}>
        <fieldset className="cn-choices" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))' }}>
          <legend className="cn-legend" style={{ marginBottom: 8 }}>Specialty</legend>
          {SPECIALTIES.map((s) => (
            <label key={s.id} className="cn-choice">
              <input type="radio" name="specialty" value={s.id} checked={form.specialty === s.id} onChange={() => onChange('specialty', s.id)} />
              <span>
                {s.id}
                <small>
                  {s.doctor} · {s.fee}
                </small>
              </span>
            </label>
          ))}
        </fieldset>
        <fieldset className="cn-choices">
          <legend className="cn-legend" style={{ marginBottom: 8 }}>Consultation type</legend>
          {CONSULT_TYPES.map((c) => (
            <label key={c.id} className="cn-choice">
              <input type="radio" name="consultType" value={c.id} checked={form.consultType === c.id} onChange={() => onChange('consultType', c.id)} />
              <span>
                {c.id}
                <small>{c.note}</small>
              </span>
            </label>
          ))}
        </fieldset>
        <div className="cn-row">
          <Field id="cn-date" label="Preferred date">
            <select id="cn-date" className="cn-input" value={form.date} onChange={(e) => onChange('date', e.target.value)}>
              {dates.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </select>
          </Field>
          <Field id="cn-slot" label="Time slot (IST)">
            <select id="cn-slot" className="cn-input" value={form.slot} onChange={(e) => onChange('slot', e.target.value)}>
              {SLOTS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="cn-actions">
          <button type="button" className="cn-btn cn-btn-secondary" onClick={onBack}>
            ← Back
          </button>
          <button type="submit" className="cn-btn cn-btn-primary">
            Continue to health information →
          </button>
        </div>
      </form>
    </StepShell>
  );
}

export function HealthStep({
  form,
  onChange,
  onNext,
  onBack,
  consent,
  setConsent,
}: {
  form: ConsultationFormState;
  onChange: Change;
  onNext: () => void;
  onBack: () => void;
  consent: boolean;
  setConsent: (v: boolean) => void;
}) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onNext();
  };
  return (
    <StepShell eyebrow="Step 3 of 5" title="Health information" lead="Tell the doctor what's going on. This is health data, among the most sensitive information a site can collect.">
      <form className="cn-form" onSubmit={submit}>
        <Field id="cn-symptoms" label="Symptoms" sensitive hint="Describe what you're experiencing in your own words.">
          <textarea id="cn-symptoms" name="symptoms" className="cn-input" required rows={4} value={form.symptoms} onChange={(e) => onChange('symptoms', e.target.value)} placeholder="e.g. Persistent chest pain and shortness of breath" aria-describedby="cn-symptoms-hint" />
        </Field>
        <div className="cn-row">
          <Field id="cn-duration" label="Duration">
            <select id="cn-duration" className="cn-input" value={form.duration} onChange={(e) => onChange('duration', e.target.value)}>
              {['Less than a day', '1–3 days', '4–7 days', '1–4 weeks', 'More than a month'].map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </Field>
          <Field id="cn-allergies" label="Known allergies" sensitive>
            <input id="cn-allergies" name="allergies" className="cn-input" value={form.allergies} onChange={(e) => onChange('allergies', e.target.value)} placeholder="e.g. Penicillin" />
          </Field>
        </div>
        <Field id="cn-medications" label="Current medications" sensitive>
          <input id="cn-medications" name="medications" className="cn-input" value={form.medications} onChange={(e) => onChange('medications', e.target.value)} placeholder="e.g. Metformin 500 mg" />
        </Field>
        <label className="cn-check">
          <input type="checkbox" required checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>I consent to a teleconsultation and to CareNow sharing my details with the treating doctor.</span>
        </label>
        <div className="cn-actions">
          <button type="button" className="cn-btn cn-btn-secondary" onClick={onBack}>
            ← Back
          </button>
          <button type="submit" className="cn-btn cn-btn-primary">
            Review booking →
          </button>
        </div>
      </form>
    </StepShell>
  );
}

export function ReviewStep({
  form,
  onEdit,
  onConfirm,
  busy,
  protectedOn,
}: {
  form: ConsultationFormState;
  onEdit: (step: StepIndex) => void;
  onConfirm: () => void;
  busy: boolean;
  protectedOn: boolean;
}) {
  const doc = doctorFor(form.specialty);
  return (
    <StepShell eyebrow="Step 4 of 5" title="Review your booking" lead="Check everything before you confirm. Confirming triggers the site's analytics, ad pixel, session replay and error monitoring.">
      <div className="cn-review">
        <section aria-labelledby="rv-patient">
          <h2 id="rv-patient">
            Patient <button type="button" className="cn-link-btn" onClick={() => onEdit(0)}>Edit<span className="sr-only"> patient details</span></button>
          </h2>
          <dl className="cn-dl">
            <dt>Name</dt>
            <dd>{form.name}</dd>
            <dt>Email</dt>
            <dd>{form.email}</dd>
            <dt>Mobile</dt>
            <dd>{form.mobile}</dd>
            <dt>Date of birth</dt>
            <dd>{form.dob}</dd>
            <dt>City</dt>
            <dd>{form.city}</dd>
            <dt>Insurance ID</dt>
            <dd>{form.aadhaar ? 'Provided' : 'Not provided'}</dd>
          </dl>
        </section>
        <section aria-labelledby="rv-appt">
          <h2 id="rv-appt">
            Appointment <button type="button" className="cn-link-btn" onClick={() => onEdit(1)}>Edit<span className="sr-only"> appointment</span></button>
          </h2>
          <dl className="cn-dl">
            <dt>Specialty</dt>
            <dd>{form.specialty}</dd>
            <dt>Doctor</dt>
            <dd>{doc.doctor}</dd>
            <dt>Type</dt>
            <dd>{form.consultType}</dd>
            <dt>When</dt>
            <dd>
              {form.date} · {form.slot} IST
            </dd>
            <dt>Fee</dt>
            <dd>{doc.fee}</dd>
          </dl>
        </section>
        <section aria-labelledby="rv-health" style={{ gridColumn: '1 / -1' }}>
          <h2 id="rv-health">
            Health information <button type="button" className="cn-link-btn" onClick={() => onEdit(2)}>Edit<span className="sr-only"> health information</span></button>
          </h2>
          <dl className="cn-dl">
            <dt>Symptoms</dt>
            <dd>{form.symptoms}</dd>
            <dt>Duration</dt>
            <dd>{form.duration}</dd>
            <dt>Medications</dt>
            <dd>{form.medications || '—'}</dd>
            <dt>Allergies</dt>
            <dd>{form.allergies || '—'}</dd>
          </dl>
        </section>
      </div>
      <div className={`cn-banner ${protectedOn ? 'ok' : 'bad'}`} role="note">
        <span aria-hidden="true">{protectedOn ? '🛡' : '⚠'}</span>
        <span>
          {protectedOn
            ? 'ShadowGate is ON: third-party scripts will be inspected and sensitive values removed before anything leaves this page.'
            : 'ShadowGate is OFF: the third-party scripts on this page will receive whatever they collect.'}
        </span>
      </div>
      <div className="cn-actions" style={{ marginTop: 20 }}>
        <button type="button" className="cn-btn cn-btn-secondary" onClick={() => onEdit(2)}>
          ← Back
        </button>
        <button type="button" className="cn-btn cn-btn-primary" onClick={onConfirm} disabled={busy}>
          {busy ? 'Booking…' : 'Confirm booking'}
        </button>
      </div>
    </StepShell>
  );
}
