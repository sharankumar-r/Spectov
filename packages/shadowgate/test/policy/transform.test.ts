import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { generaliseValue } from '../../src/policy/generalise.js';
import { transformPayload, redactPayload } from '../../src/policy/transform.js';
import type { Action, Finding, SensitiveType } from '../../src/schema.js';
import { generateVariants } from '../../src/taint/encoders.js';
import { parseOutgoingPayload } from '../../src/payload/parse.js';

describe('Generalisation Rules (policy/generalise.ts)', () => {
  it('generalises DOB into age bands (18-24, 25-34, ...)', () => {
    const currentYear = new Date().getFullYear();
    const age22Year = currentYear - 22;
    const age30Year = currentYear - 30;
    const age48Year = currentYear - 48;
    const age70Year = currentYear - 70;

    expect(generaliseValue(`15/05/${age22Year}`, 'DOB')).toBe('18-24');
    expect(generaliseValue(`10-03-${age30Year}`, 'DOB')).toBe('25-34');
    expect(generaliseValue(`01 Jan ${age48Year}`, 'DOB')).toBe('45-54');
    expect(generaliseValue(`20/11/${age70Year}`, 'DOB')).toBe('65+');
  });

  it('generalises full address to city only', () => {
    expect(generaliseValue('42 MG Road, Indiranagar, Bengaluru, Karnataka 560038', 'ADDRESS')).toBe('Bengaluru');
    expect(generaliseValue('Flat 301, Sea View Apartments, Bandra West, Mumbai 400050', 'ADDRESS')).toBe('Mumbai');
    expect(generaliseValue('12 Park Street, Kolkata', 'ADDRESS')).toBe('Kolkata');
  });

  it('generalises phone numbers keeping only the last 2 digits', () => {
    const res1 = generaliseValue('+91 9876543210', 'PHONE_IN');
    expect(res1.endsWith('10')).toBe(true);
    expect(res1).not.toContain('98765432');
    expect(res1.replace(/\D/g, '')).toBe('10');

    const res2 = generaliseValue('9811223344', 'PHONE_IN');
    expect(res2).toBe('********44');
  });
});

describe('Table-Driven Payload Transformation Tests (Action x Payload Kind)', () => {
  const email = 'ananya.rao@example.com';
  const phone = '+91 9876543210';

  type PayloadKind = 'query' | 'json' | 'form-encoded' | 'formdata' | 'text';

  const makePayload = (kind: PayloadKind): { url: string; body: unknown } => {
    switch (kind) {
      case 'query':
        return {
          url: `https://tracker.thirdparty.net/collect?em=${encodeURIComponent(email)}&keep=ok`,
          body: null,
        };
      case 'json':
        return {
          url: 'https://tracker.thirdparty.net/collect',
          body: JSON.stringify({
            user: { email, role: 'patient' },
            tags: ['a', 'b'],
          }),
        };
      case 'form-encoded': {
        const params = new URLSearchParams();
        params.set('em', email);
        params.set('keep', 'ok');
        return {
          url: 'https://tracker.thirdparty.net/collect',
          body: params.toString(),
        };
      }
      case 'formdata': {
        const fd = new FormData();
        fd.append('em', email);
        fd.append('keep', 'ok');
        return {
          url: 'https://tracker.thirdparty.net/collect',
          body: fd,
        };
      }
      case 'text':
        return {
          url: 'https://tracker.thirdparty.net/collect',
          body: `Contact user ${email} immediately`,
        };
    }
  };

  const makeFinding = (kind: PayloadKind): Finding => ({
    type: 'EMAIL',
    via: 'recogniser',
    encoding: 'raw',
    location:
      kind === 'query'
        ? 'query.em'
        : kind === 'json'
          ? 'body.json.user.email'
          : kind === 'form-encoded' || kind === 'formdata'
            ? 'body.form.em'
            : 'body.text',
    confidence: 0.95,
  });

  const payloadKinds: PayloadKind[] = ['query', 'json', 'form-encoded', 'formdata', 'text'];
  const actions: Array<{ action: Exclude<Action, 'block'> }> = [
    { action: 'allow' },
    { action: 'log_only' },
    { action: 'redact' },
    { action: 'drop' },
    { action: 'generalise' },
  ];

  describe.each(
    actions.flatMap((a) => payloadKinds.map((k) => ({ action: a.action, kind: k }))),
  )('Action "$action" on payload kind "$kind"', ({ action, kind }) => {
    it('applies expected structural transformation without corrupting unrelated fields', () => {
      const { url, body } = makePayload(kind);
      const finding = makeFinding(kind);

      const res = transformPayload({
        url,
        body,
        findingActions: [{ finding, action, matchedValue: email }],
      });

      if (action === 'allow' || action === 'log_only') {
        if (kind === 'query') {
          expect(decodeURIComponent(res.url)).toContain(email);
        } else if (kind === 'form-encoded') {
          expect(decodeURIComponent(String(res.body))).toContain(email);
        } else if (kind === 'formdata') {
          expect((res.body as FormData).get('em')).toBe(email);
          expect((res.body as FormData).get('keep')).toBe('ok');
        } else {
          expect(String(res.body)).toContain(email);
        }
        return;
      }

      if (action === 'redact') {
        if (kind === 'query') {
          const parsedUrl = new URL(res.url);
          expect(parsedUrl.searchParams.get('em')).toBe('[REDACTED:EMAIL]');
          expect(parsedUrl.searchParams.get('keep')).toBe('ok');
        } else if (kind === 'json') {
          const obj = JSON.parse(String(res.body));
          expect(obj.user.email).toBe('[REDACTED:EMAIL]');
          expect(obj.user.role).toBe('patient');
          expect(obj.tags).toEqual(['a', 'b']);
        } else if (kind === 'form-encoded') {
          const parsedParams = new URLSearchParams(String(res.body));
          expect(parsedParams.get('em')).toBe('[REDACTED:EMAIL]');
          expect(parsedParams.get('keep')).toBe('ok');
        } else if (kind === 'formdata') {
          const fd = res.body as FormData;
          expect(fd.get('em')).toBe('[REDACTED:EMAIL]');
          expect(fd.get('keep')).toBe('ok');
        } else {
          expect(String(res.body)).toBe('Contact user [REDACTED:EMAIL] immediately');
        }
      }

      if (action === 'drop') {
        if (kind === 'query') {
          const parsedUrl = new URL(res.url);
          expect(parsedUrl.searchParams.has('em')).toBe(false);
          expect(parsedUrl.searchParams.get('keep')).toBe('ok');
        } else if (kind === 'json') {
          const obj = JSON.parse(String(res.body));
          expect('email' in obj.user).toBe(false);
          expect(obj.user.role).toBe('patient');
        } else if (kind === 'form-encoded') {
          const parsedParams = new URLSearchParams(String(res.body));
          expect(parsedParams.has('em')).toBe(false);
          expect(parsedParams.get('keep')).toBe('ok');
        } else if (kind === 'formdata') {
          const fd = res.body as FormData;
          expect(fd.has('em')).toBe(false);
          expect(fd.get('keep')).toBe('ok');
        } else {
          expect(String(res.body)).not.toContain(email);
        }
      }

      if (action === 'generalise') {
        if (kind === 'query') {
          const parsedUrl = new URL(res.url);
          expect(parsedUrl.searchParams.get('em')).not.toBe(email);
          expect(parsedUrl.searchParams.get('keep')).toBe('ok');
        } else if (kind === 'json') {
          const obj = JSON.parse(String(res.body));
          expect(obj.user.email).not.toBe(email);
          expect(obj.user.role).toBe('patient');
        } else if (kind === 'form-encoded') {
          const parsedParams = new URLSearchParams(String(res.body));
          expect(parsedParams.get('em')).not.toBe(email);
          expect(parsedParams.get('keep')).toBe('ok');
        } else if (kind === 'formdata') {
          const fd = res.body as FormData;
          expect(fd.get('em')).not.toBe(email);
          expect(fd.get('keep')).toBe('ok');
        } else {
          expect(String(res.body)).not.toContain(email);
        }
      }
    });
  });

  it('replaces hash-encoded matches with an empty string on redact', () => {
    const fakeHash = '6e3913852f512d76acff15d1e402c7502a5bbe6101745a7120a2a4833ebd2350';
    const res = transformPayload({
      url: `https://pixel.example.com/tr?em_hash=${fakeHash}&ev=PageView`,
      body: null,
      findingActions: [
        {
          action: 'redact',
          matchedValue: fakeHash,
          finding: {
            type: 'EMAIL',
            via: 'taint',
            encoding: 'sha256_normalized',
            location: 'query.em_hash',
            confidence: 1.0,
          },
        },
      ],
    });

    const parsed = new URL(res.url);
    expect(parsed.searchParams.get('em_hash')).toBe('');
    expect(parsed.searchParams.get('ev')).toBe('PageView');
    expect(res.url).not.toContain(fakeHash);
    expect(res.url).not.toContain('REDACTED');
  });

  it('handles multiple matches in one nested JSON payload without corrupting structure', () => {
    const json = JSON.stringify({
      patient: { email, mobile: phone, note: `Call ${phone} or write ${email}` },
      safeField: 'telemetry-ok',
    });

    const res = transformPayload({
      url: 'https://analytics.thirdparty.net/log',
      body: json,
      findingActions: [
        {
          action: 'redact',
          matchedValue: email,
          finding: { type: 'EMAIL', via: 'recogniser', encoding: 'raw', location: 'body.json.patient.email', confidence: 0.95 },
        },
        {
          action: 'generalise',
          matchedValue: phone,
          finding: { type: 'PHONE_IN', via: 'recogniser', encoding: 'raw', location: 'body.json.patient.mobile', confidence: 0.9 },
        },
        {
          action: 'redact',
          matchedValue: email,
          finding: { type: 'EMAIL', via: 'recogniser', encoding: 'raw', location: 'body.json.patient.note', confidence: 0.95 },
        },
        {
          action: 'redact',
          matchedValue: phone,
          finding: { type: 'PHONE_IN', via: 'recogniser', encoding: 'raw', location: 'body.json.patient.note', confidence: 0.9 },
        },
      ],
    });

    const out = JSON.parse(String(res.body));
    expect(out.safeField).toBe('telemetry-ok');
    expect(out.patient.email).toBe('[REDACTED:EMAIL]');
    expect(out.patient.mobile).toBe('********10');
    expect(out.patient.note).not.toContain(email);
    expect(out.patient.note).not.toContain('98765432');
    expect(out.patient.note).toContain('[REDACTED:EMAIL]');
    expect(out.patient.note).toContain('[REDACTED:PHONE_IN]');
  });

  it('redactPayload replaces target substrings cleanly', () => {
    expect(redactPayload(`hello ${email} bye`, [email], 'EMAIL')).toBe('hello [REDACTED:EMAIL] bye');
  });

  it('property test: after redact or drop, JSON output remains valid and contains zero tainted variants', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.stringMatching(/^[a-zA-Z0-9]{4,10}$/).map((s) => `${s}.user@example.com`),
        fc.constantFrom('redact' as const, 'drop' as const),
        fc.stringMatching(/^[a-zA-Z]{3,8}$/),
        async (secretEmail, action, safeNote) => {
          const variants = await generateVariants(secretEmail, 'EMAIL', { hashes: true });
          const rawVariant = variants.find((v) => v.encoding === 'raw')?.value ?? secretEmail;
          const b64Variant = variants.find((v) => v.encoding === 'base64')?.value ?? '';
          const shaVariant = variants.find((v) => v.encoding === 'sha256_normalized')?.value ?? '';

          const payloadObj = {
            nested: {
              raw: rawVariant,
              encoded: b64Variant,
              hashed: shaVariant,
            },
            safe: safeNote,
          };
          const jsonStr = JSON.stringify(payloadObj);
          const parsed = parseOutgoingPayload(jsonStr);

          const findingActions: Array<{ finding: Finding; action: Action; matchedValue: string }> = [];
          for (const seg of parsed.segments) {
            for (const v of variants) {
              if (seg.text.includes(v.value)) {
                findingActions.push({
                  finding: {
                    type: 'EMAIL' as SensitiveType,
                    via: 'taint',
                    encoding: v.encoding,
                    location: seg.location,
                    confidence: 1.0,
                  },
                  action,
                  matchedValue: v.value,
                });
              }
            }
          }

          const transformed = transformPayload({
            url: 'https://thirdparty.example.net/collect',
            body: jsonStr,
            findingActions,
          });

          const outStr = String(transformed.body);
          // Valid JSON check
          const reparsed = JSON.parse(outStr);
          expect(reparsed.safe).toBe(safeNote);

          // Must not contain raw, base64, or sha256 variants
          expect(outStr).not.toContain(rawVariant);
          if (b64Variant.length >= 4) expect(outStr).not.toContain(b64Variant);
          if (shaVariant.length >= 16) expect(outStr.toLowerCase()).not.toContain(shaVariant.toLowerCase());
        },
      ),
      { numRuns: 30 },
    );
  });
});
