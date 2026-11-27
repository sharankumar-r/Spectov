import * as fs from 'fs';
import * as path from 'path';
import { generateVerhoeffCheckDigit } from '../packages/shadowgate/src/detect/verhoeff.js';
import { generateGSTINCheckDigit } from '../packages/shadowgate/src/detect/gstin.js';

interface FixtureCase {
  id: string;
  label: 'positive' | 'negative';
  synthetic: true;
  seed: number;
  payload: string;
  payloadType: 'json' | 'url-encoded' | 'form-data' | 'text';
  expectedType: string | null;
  description: string;
}

const positiveCases: FixtureCase[] = [];
const negativeCases: FixtureCase[] = [];

// Seeded pseudo-random generator (LCG)
function createRng(initialSeed: number) {
  let s = initialSeed;
  return function () {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const rng = createRng(424242);

// Synthetic Indian names
const firstNames = ['Arjun', 'Priya', 'Rahul', 'Ananya', 'Rohan', 'Sneha', 'Vikram', 'Divya', 'Amit', 'Neha', 'Sanjay', 'Pooja'];
const lastNames = ['Sharma', 'Verma', 'Patel', 'Nair', 'Rao', 'Iyer', 'Gupta', 'Singh', 'Reddy', 'Mehta', 'Das', 'Joshi'];

function pick<T>(arr: T[]): T {
  return arr[Math.floor(rng() * arr.length)]!;
}

// 1. Generate 120 Positive Cases
let seedCounter = 1000;

// Positive Subgroup 1: Emails (20 cases)
for (let i = 0; i < 20; i++) {
  const first = pick(firstNames).toLowerCase();
  const last = pick(lastNames).toLowerCase();
  const email = `${first}.${last}${i + 1}@example.com`;
  seedCounter++;

  let payload = '';
  let payloadType: 'json' | 'url-encoded' | 'form-data' | 'text' = 'json';

  if (i % 4 === 0) {
    payload = JSON.stringify({ user: { profile: { email } } });
    payloadType = 'json';
  } else if (i % 4 === 1) {
    payload = `email=${encodeURIComponent(email)}&status=active`;
    payloadType = 'url-encoded';
  } else if (i % 4 === 2) {
    payload = `------WebKitFormBoundary\r\nContent-Disposition: form-data; name="email"\r\n\r\n${email}\r\n------WebKitFormBoundary--`;
    payloadType = 'form-data';
  } else {
    payload = `Please contact customer service at ${email} for support.`;
    payloadType = 'text';
  }

  positiveCases.push({
    id: `pos-email-${i + 1}`,
    label: 'positive',
    synthetic: true,
    seed: seedCounter,
    payload,
    payloadType,
    expectedType: 'EMAIL',
    description: `Synthetic email in ${payloadType} format`,
  });
}

// Positive Subgroup 2: Indian Phones (20 cases)
for (let i = 0; i < 20; i++) {
  const prefix = pick(['+91 ', '+91-', '91', '0', '']);
  const subscriber = `98${Math.floor(10000000 + rng() * 89999999)}`;
  const phone = `${prefix}${subscriber}`;
  seedCounter++;

  let payload = '';
  let payloadType: 'json' | 'url-encoded' | 'text' = 'json';

  if (i % 3 === 0) {
    payload = JSON.stringify({ account: { mobile: phone } });
  } else if (i % 3 === 1) {
    payload = `phone=${encodeURIComponent(phone)}&country=IN`;
    payloadType = 'url-encoded';
  } else {
    payload = `Dispatch notification sent to phone ${phone} on delivery.`;
    payloadType = 'text';
  }

  positiveCases.push({
    id: `pos-phone-${i + 1}`,
    label: 'positive',
    synthetic: true,
    seed: seedCounter,
    payload,
    payloadType,
    expectedType: 'PHONE_IN',
    description: `Synthetic Indian mobile phone with prefix "${prefix}"`,
  });
}

// Positive Subgroup 3: Verhoeff-Valid Aadhaar Numbers (15 cases)
for (let i = 0; i < 15; i++) {
  const firstDigit = String(Math.floor(2 + rng() * 8)); // 2-9
  const middle10 = String(Math.floor(1000000000 + rng() * 8999999999));
  const base11 = firstDigit + middle10;
  const checkDigit = generateVerhoeffCheckDigit(base11);
  const aadhaar = base11 + checkDigit;
  seedCounter++;

  let formatted = aadhaar;
  if (i % 3 === 1) {
    formatted = `${aadhaar.slice(0, 4)} ${aadhaar.slice(4, 8)} ${aadhaar.slice(8, 12)}`;
  } else if (i % 3 === 2) {
    formatted = `${aadhaar.slice(0, 4)}-${aadhaar.slice(4, 8)}-${aadhaar.slice(8, 12)}`;
  }

  positiveCases.push({
    id: `pos-aadhaar-${i + 1}`,
    label: 'positive',
    synthetic: true,
    seed: seedCounter,
    payload: JSON.stringify({ identity: { aadhaarNumber: formatted } }),
    payloadType: 'json',
    expectedType: 'AADHAAR',
    description: `Synthetic Verhoeff-valid Aadhaar formatted as "${formatted}"`,
  });
}

// Positive Subgroup 4: PAN Numbers (15 cases)
for (let i = 0; i < 15; i++) {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let panPrefix = '';
  for (let l = 0; l < 5; l++) panPrefix += pick(letters.split(''));
  const panDigits = String(Math.floor(1000 + rng() * 8999));
  const panSuffix = pick(letters.split(''));
  const pan = `${panPrefix}${panDigits}${panSuffix}`;
  seedCounter++;

  positiveCases.push({
    id: `pos-pan-${i + 1}`,
    label: 'positive',
    synthetic: true,
    seed: seedCounter,
    payload: i % 2 === 0 ? JSON.stringify({ tax: { panNumber: pan } }) : `Tax audit reference: ${pan}`,
    payloadType: i % 2 === 0 ? 'json' : 'text',
    expectedType: 'PAN',
    description: `Synthetic uppercase PAN identifier ${pan}`,
  });
}

// Positive Subgroup 5: GSTIN (15 cases)
for (let i = 0; i < 15; i++) {
  const stateCode = (i % 35 + 1).toString().padStart(2, '0');
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let pan = '';
  for (let l = 0; l < 5; l++) pan += pick(letters.split(''));
  pan += String(Math.floor(1000 + rng() * 8999)) + pick(letters.split(''));
  const entity = pick(['1', '2', '3', 'Z']);
  const base14 = `${stateCode}${pan}${entity}Z`;
  const checkChar = generateGSTINCheckDigit(base14);
  const gstin = `${base14}${checkChar}`;
  seedCounter++;

  positiveCases.push({
    id: `pos-gstin-${i + 1}`,
    label: 'positive',
    synthetic: true,
    seed: seedCounter,
    payload: JSON.stringify({ invoice: { vendorGSTIN: gstin } }),
    payloadType: 'json',
    expectedType: 'GSTIN',
    description: `Synthetic verified mod-36 GSTIN ${gstin}`,
  });
}

// Positive Subgroup 6: UPI Virtual Payment Addresses (10 cases)
for (let i = 0; i < 10; i++) {
  const handle = pick(['oksbi', 'okhdfcbank', 'paytm', 'upi', 'icici', 'axl', 'barodampay']);
  const upiId = `${pick(firstNames).toLowerCase()}${Math.floor(100 + rng() * 899)}@${handle}`;
  seedCounter++;

  positiveCases.push({
    id: `pos-upi-${i + 1}`,
    label: 'positive',
    synthetic: true,
    seed: seedCounter,
    payload: `Payment request forwarded to ${upiId} for order checkout`,
    payloadType: 'text',
    expectedType: 'UPI',
    description: `Synthetic UPI virtual payment address ${upiId}`,
  });
}

// Positive Subgroup 7: Payment Cards (10 cases)
for (let i = 0; i < 10; i++) {
  const card = '4111111111111111'; // valid Luhn
  seedCounter++;

  positiveCases.push({
    id: `pos-card-${i + 1}`,
    label: 'positive',
    synthetic: true,
    seed: seedCounter,
    payload: JSON.stringify({ billing: { cardNumber: card } }),
    payloadType: 'json',
    expectedType: 'CARD',
    description: `Synthetic Luhn-valid card number`,
  });
}

// Positive Subgroup 8: Contextual field customer_email with non-standard value (5 cases)
for (let i = 0; i < 5; i++) {
  const alias = `user-alias-${i + 10}`;
  seedCounter++;

  positiveCases.push({
    id: `pos-ctx-email-${i + 1}`,
    label: 'positive',
    synthetic: true,
    seed: seedCounter,
    payload: JSON.stringify({ customer_email: alias }),
    payloadType: 'json',
    expectedType: 'EMAIL',
    description: `Contextual field customer_email with non-standard alias`,
  });
}

// Positive Subgroup 9: Sensitive value in nested arrays & multiple matches (10 cases)
for (let i = 0; i < 10; i++) {
  const email = `nested.contact${i}@example.com`;
  const phone = `+91 981122334${i}`;
  seedCounter++;

  positiveCases.push({
    id: `pos-nested-${i + 1}`,
    label: 'positive',
    synthetic: true,
    seed: seedCounter,
    payload: JSON.stringify({
      organization: {
        departments: [
          { name: 'Support', contacts: [email, phone] },
        ],
      },
    }),
    payloadType: 'json',
    expectedType: 'EMAIL',
    description: `Nested array containing multiple sensitive identifiers`,
  });
}

// 2. Generate 120 Negative Cases
seedCounter = 3000;

// Negative Subgroup 1: Words resembling fragments of email syntax (20 cases)
const emailFragments = [
  'Send email to the administrator for account activation',
  'Please note that email is required for registration',
  'Contact us at user at domain dot com for inquiries',
  'No email provided in application form',
  'The word email should not trigger false positives',
  'User forgot password and requested email verification',
  'Enter your work or personal email address',
  'Email notifications are currently disabled',
  'Check your email spam folder for password reset',
  'Support desk email dispatch system online',
  'Confirmation email has been queued',
  'Email delivery status: pending',
  'Verify email before accessing portal',
  'Update contact email in user settings',
  'Email digest frequency set to weekly',
  'System log: email service healthy',
  'Invalid email format warning displayed',
  'Auto-reply email configured by employee',
  'Secondary email address is optional',
  'Email template rendered without errors',
];
emailFragments.forEach((text, i) => {
  seedCounter++;
  negativeCases.push({
    id: `neg-email-frag-${i + 1}`,
    label: 'negative',
    synthetic: true,
    seed: seedCounter,
    payload: text,
    payloadType: 'text',
    expectedType: null,
    description: `Free text mentioning "email" without any actual address`,
  });
});

// Negative Subgroup 2: Long product, order, session IDs & UUIDs (25 cases)
for (let i = 0; i < 25; i++) {
  seedCounter++;
  const idVal = i % 2 === 0
    ? `PROD-SKU-${Math.floor(100000000000 + rng() * 899999999999)}`
    : `c3b5a1f2-789a-4bc3-9e12-${Math.floor(100000000000 + rng() * 899999999999).toString(16)}`;

  negativeCases.push({
    id: `neg-order-id-${i + 1}`,
    label: 'negative',
    synthetic: true,
    seed: seedCounter,
    payload: JSON.stringify({ order: { trackingId: idVal, status: 'shipped' } }),
    payloadType: 'json',
    expectedType: null,
    description: `Benign SKU/order/UUID identifier not configured as sensitive`,
  });
}

// Negative Subgroup 3: Postal codes, prices, quantities & timestamps (25 cases)
for (let i = 0; i < 25; i++) {
  seedCounter++;
  const pin = `5600${(i + 1).toString().padStart(2, '0')}`;
  const price = (199.99 + i * 15.5).toFixed(2);
  const ts = 1732700000000 + i * 3600000;

  negativeCases.push({
    id: `neg-price-pin-${i + 1}`,
    label: 'negative',
    synthetic: true,
    seed: seedCounter,
    payload: JSON.stringify({
      shipping: { postalCode: pin, country: 'IN' },
      payment: { amount: price, currency: 'INR' },
      createdAt: ts,
    }),
    payloadType: 'json',
    expectedType: null,
    description: `Benign postal code, price, and timestamp metadata`,
  });
}

// Negative Subgroup 4: Near-misses with bad checksums or bad formats (25 cases)
for (let i = 0; i < 25; i++) {
  seedCounter++;
  let badVal = '';
  let desc = '';

  if (i % 4 === 0) {
    // Bad Verhoeff checksum Aadhaar
    badVal = '234567890125';
    desc = '12-digit number with invalid Verhoeff checksum';
  } else if (i % 4 === 1) {
    // Bad Luhn card
    badVal = '4111111111111112';
    desc = '16-digit card number with invalid Luhn checksum';
  } else if (i % 4 === 2) {
    // Lowercase PAN (prompt: PAN with lowercase letters is negative near-miss)
    badVal = 'abcde1234f';
    desc = 'Lowercase PAN candidate (rejected by strict uppercase recogniser)';
  } else {
    // 11 digits
    badVal = '23456789012';
    desc = '11-digit number (too short for Aadhaar or 12-digit phone)';
  }

  negativeCases.push({
    id: `neg-near-miss-${i + 1}`,
    label: 'negative',
    synthetic: true,
    seed: seedCounter,
    payload: JSON.stringify({ itemCode: badVal }),
    payloadType: 'json',
    expectedType: null,
    description: desc,
  });
}

// Negative Subgroup 5: Random hex, cryptographic nonces & hashes (25 cases)
for (let i = 0; i < 25; i++) {
  seedCounter++;
  const hex = Array.from({ length: 32 }, () => Math.floor(rng() * 16).toString(16)).join('');

  negativeCases.push({
    id: `neg-hex-nonce-${i + 1}`,
    label: 'negative',
    synthetic: true,
    seed: seedCounter,
    payload: JSON.stringify({ csrfToken: hex, traceId: `trace-${hex.slice(0, 8)}` }),
    payloadType: 'json',
    expectedType: null,
    description: `Random hexadecimal cryptographic nonce/token`,
  });
}

const fixtureData = {
  version: 'detector.v1',
  generatedAt: new Date().toISOString(),
  description: 'Synthetic labelled test fixture for ShadowGate detector evaluation (zero real personal data)',
  totalCases: positiveCases.length + negativeCases.length,
  positiveCount: positiveCases.length,
  negativeCount: negativeCases.length,
  cases: [...positiveCases, ...negativeCases],
};

const outPath = path.resolve(process.cwd(), 'fixtures/detector.v1.json');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(fixtureData, null, 2), 'utf8');

console.log(`Generated ${fixtureData.totalCases} cases (${fixtureData.positiveCount} positive, ${fixtureData.negativeCount} negative) to ${outPath}`);
