import { describe, it, expect } from 'vitest';
import {
  maskInputFn,
  maskTextFn,
  createRrwebMaskInputFn,
  createRrwebMaskTextFn,
  createRrwebOptions,
} from '../../src/adapters/rrweb.js';
import { generateVerhoeffCheckDigit } from '../../src/detect/verhoeff.js';

describe('rrweb Session Replay Adapter (adapters/rrweb.ts)', () => {
  it('maskInputFn masks sensitive inputs (email, phone, aadhaar, password input element)', () => {
    const validAadhaar = '23456789012' + generateVerhoeffCheckDigit('23456789012');

    expect(maskInputFn('patient@example.com')).toBe('[REDACTED:EMAIL]');
    expect(maskInputFn('+91 9876543210')).toBe('[REDACTED:PHONE_IN]');
    expect(maskInputFn(validAadhaar)).toBe('[REDACTED:AADHAAR]');

    // Element attribute inspection (e.g. input[type="password"] or data-sensitive)
    const pwdInput = document.createElement('input');
    pwdInput.type = 'password';
    expect(maskInputFn('MySecretPass123', pwdInput)).toBe('[REDACTED:PASSWORD]');

    // Non-sensitive harmless UI search query stays visible
    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    expect(maskInputFn('cardiology clinic hours', searchInput)).toBe('cardiology clinic hours');
  });

  it('maskTextFn masks inline sensitive tokens in DOM text nodes while leaving surrounding UI text intact', () => {
    const out = maskTextFn('Welcome back, reach Dr. at doctor@carenow.health or +91 9876543210 today.');
    expect(out).not.toContain('doctor@carenow.health');
    expect(out).not.toContain('9876543210');
    expect(out).toContain('[REDACTED:EMAIL]');
    expect(out).toContain('[REDACTED:PHONE_IN]');
    expect(out).toContain('Welcome back');
  });

  it('createRrwebOptions exports standard rrweb option keys (maskInputFn, maskTextFn, maskInputOptions)', () => {
    const opts = createRrwebOptions();
    expect(typeof opts.maskInputFn).toBe('function');
    expect(typeof opts.maskTextFn).toBe('function');
    expect(opts.maskInputOptions).toEqual({ password: true });

    const customInputMask = createRrwebMaskInputFn();
    const customTextMask = createRrwebMaskTextFn();
    expect(customInputMask('ananya@example.com')).toBe('[REDACTED:EMAIL]');
    expect(customTextMask('Email: ananya@example.com')).toBe('Email: [REDACTED:EMAIL]');
  });
});
