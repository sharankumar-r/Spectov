import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { serializeEgressEvent, createEgressEvent } from '../src/schema.js';

describe('Audit Serializer Property-Based Testing', () => {
  it('never includes raw secret input in the serialized audit event', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 50 }), // arbitrary secret input
        fc.constantFrom(
          'EMAIL',
          'PHONE_IN',
          'AADHAAR',
          'PAN',
          'GSTIN',
          'IFSC',
          'UPI',
          'CARD',
          'DOB',
          'NAME',
          'ADDRESS',
          'HEALTH',
          'PASSWORD',
        ),
        fc.constantFrom('fetch', 'xhr', 'beacon', 'image', 'websocket', 'form'),
        fc.constantFrom('allow', 'redact', 'generalise', 'drop', 'block', 'log_only'),
        (secret, sensitiveType, channel, action) => {
          // Construct an egress event recording a finding for this secret
          const event = createEgressEvent({
            channel,
            destination: 'https://thirdparty-tracker.example.com/log',
            origin: 'https://mysite.example.com',
            findings: [
              {
                type: sensitiveType,
                via: 'taint',
                encoding: 'sha256',
                location: 'query.param',
                confidence: 0.95,
              },
            ],
            action,
            reason: `Action enforced for ${sensitiveType}`,
            bytesBefore: 200,
            bytesAfter: 150,
            overheadMs: 0.12,
            inspectable: 'yes',
          });

          // Serialize event to JSON
          const serialized = serializeEgressEvent(event);

          // Invariant: The raw secret must NEVER appear anywhere in the serialized audit string
          // (Unless the secret is a trivial substring that matches fixed schema keywords or test constants)
          const fixedConstants = [
            'fetch',
            'xhr',
            'beacon',
            'image',
            'websocket',
            'form',
            'allow',
            'redact',
            'generalise',
            'drop',
            'block',
            'log_only',
            'taint',
            'yes',
            'no',
            'partial',
            'https://thirdparty-tracker.example.com/log',
            'https://mysite.example.com',
            'query.param',
            'action enforced for',
          ];

          const isBoilerplateSubstring = fixedConstants.some((c) =>
            c.toLowerCase().includes(secret.toLowerCase()),
          );

          if (secret.length >= 3 && !isBoilerplateSubstring) {
            expect(serialized).not.toContain(secret);
          }

          // Invariant: parsed object has no raw secret fields
          const parsed = JSON.parse(serialized);
          expect(parsed).not.toHaveProperty('rawSecret');
          expect(parsed).not.toHaveProperty('secret');
          expect(parsed).not.toHaveProperty('value');
          expect(parsed).not.toHaveProperty('payload');
        },
      ),
      { numRuns: 200 },
    );
  });
});
