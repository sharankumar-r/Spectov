import { describe, it, expect } from 'vitest';
import {
  generateVariants,
  computeSha256Hex,
  computeSha1Hex,
  type TransformChain,
} from '../../src/taint/encoders.js';

describe('Taint Encoders & Variant Generators (Phase 3)', () => {
  it("matches Meta's documented example: SHA-256 of jsmith@example.com", async () => {
    // Meta documented vector:
    // Email: jsmith@example.com -> SHA-256: 6e3913852f512d76acff15d1e402c7502a5bbe6101745a7120a2a4833ebd2350
    const raw = '  JSmith@Example.Com  ';
    const hash = await computeSha256Hex(raw.trim().toLowerCase());
    expect(hash).toBe('6e3913852f512d76acff15d1e402c7502a5bbe6101745a7120a2a4833ebd2350');
  });

  it('computes SHA-1 hex accurately using crypto.subtle', async () => {
    const input = 'test-token-value';
    const sha1 = await computeSha1Hex(input);
    expect(sha1).toBe('5cb84d0e3fc4427ab0d03f745558796ece6d2d18');
  });

  it('generates all required deterministic variants for text values', async () => {
    const email = ' John.Doe+test@Clinic.org ';
    const variants = await generateVariants(email, 'EMAIL', { hashes: true });

    const encodings = variants.map((v) => v.encoding);
    const strings = variants.map((v) => v.value);

    // 1. Raw
    expect(encodings).toContain('raw');
    expect(strings).toContain(email);

    // 2. Trimmed
    expect(encodings).toContain('trimmed');
    expect(strings).toContain('John.Doe+test@Clinic.org');

    // 3. Lowercase
    expect(encodings).toContain('lowercase');
    expect(strings).toContain('john.doe+test@clinic.org');

    // 4. Uppercase
    expect(encodings).toContain('uppercase');
    expect(strings).toContain('JOHN.DOE+TEST@CLINIC.ORG');

    // 5. Stripped punctuation/whitespace
    expect(encodings).toContain('stripped');
    expect(strings).toContain('JohnDoetestClinicorg');

    // 6. encodeURIComponent
    expect(encodings).toContain('urlenc');
    expect(strings).toContain(encodeURIComponent('John.Doe+test@Clinic.org'));

    // 7. Form-encoded (+ for spaces)
    const textWithSpaces = 'John Doe Symptoms';
    const formVariants = await generateVariants(textWithSpaces, 'HEALTH', { hashes: false });
    expect(formVariants.some((v) => v.encoding === 'form' && v.value === 'John+Doe+Symptoms')).toBe(true);

    // 8. Base64 & Base64url
    expect(encodings).toContain('base64');
    expect(encodings).toContain('base64url');

    // 9. SHA-256 and SHA-1 hashes
    expect(encodings).toContain('sha256_normalized');
    expect(encodings).toContain('sha256_raw');
    expect(encodings).toContain('sha1');
  });

  it('generates digits-only and E.164 variants for phone numbers', async () => {
    const phone = '+91 (98765) 43210';
    const variants = await generateVariants(phone, 'PHONE_IN', { hashes: false });

    const strings = variants.map((v) => v.value);
    expect(strings).toContain('919876543210'); // digits only
    expect(strings).toContain('+919876543210'); // E.164 formatted
  });

  it('respects transforms.hashes flag: skips hashes when hashes: false', async () => {
    const secret = 'ConfidentialPatientData';
    const variants = await generateVariants(secret, 'PASSWORD', { hashes: false });

    const encodings = variants.map((v) => v.encoding);
    expect(encodings).not.toContain('sha256_normalized');
    expect(encodings).not.toContain('sha256_raw');
    expect(encodings).not.toContain('sha1');
  });

  it('applies registered custom transform chains in declared order', async () => {
    const input = 'PatientSecret123';
    const customTransforms: TransformChain[] = [
      {
        name: 'prefix_strip',
        transform: (val: string) => val.replace(/^Patient/, ''),
      },
      {
        name: 'custom_reverse',
        transform: (val: string) => val.split('').reverse().join(''),
      },
    ];

    const variants = await generateVariants(input, 'PASSWORD', {
      hashes: false,
      customTransforms,
    });

    const customVariant = variants.find((v) => v.encoding === 'custom:custom_reverse');
    expect(customVariant).toBeDefined();
    // After prefix_strip: 'Secret123' -> reversed: '321terceS'
    expect(customVariant?.value).toBe('321terceS');
  });

  it('never taints or generates variants for values shorter than 4 characters', async () => {
    const shortVal = 'abc';
    const variants = await generateVariants(shortVal, 'NAME', { hashes: true });
    expect(variants).toHaveLength(0);
  });
});
