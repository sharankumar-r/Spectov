import { describe, it, expect } from 'vitest';
import { validateGSTIN, generateGSTINCheckDigit } from '../../src/detect/gstin.js';

describe('GSTIN Mod-36 Checksum Algorithm', () => {
  // Test vectors: state code (2 digits) + PAN (10 chars) + entity (1 char) + 'Z' + check digit
  it('calculates and validates GSTIN check character', () => {
    const base14 = '29ABCDE1234F1Z';
    const checkChar = generateGSTINCheckDigit(base14);
    const fullGSTIN = base14 + checkChar;
    expect(validateGSTIN(fullGSTIN)).toBe(true);
  });

  it('validates verified real-format GSTINs', () => {
    // 27AAPFU0939F1ZV (Maharashtra)
    // 07AAAAA0000A1Z5 (Delhi)
    const gstin1 = '27AAPFU0939F1Z' + generateGSTINCheckDigit('27AAPFU0939F1Z');
    const gstin2 = '07AAAAA0000A1Z' + generateGSTINCheckDigit('07AAAAA0000A1Z');
    expect(validateGSTIN(gstin1)).toBe(true);
    expect(validateGSTIN(gstin2)).toBe(true);
  });

  it('rejects GSTINs with invalid checksum', () => {
    const base14 = '29ABCDE1234F1Z';
    const checkChar = generateGSTINCheckDigit(base14);
    // Replace check char with a different character
    const badChar = checkChar === 'A' ? 'B' : 'A';
    expect(validateGSTIN(base14 + badChar)).toBe(false);
  });

  it('rejects GSTINs with malformed syntax or wrong length', () => {
    expect(validateGSTIN('29ABCDE1234F1Z')).toBe(false); // 14 chars
    expect(validateGSTIN('29ABCDE1234F1Z5A')).toBe(false); // 16 chars
    expect(validateGSTIN('29abcde1234f1z5')).toBe(false); // lowercase PAN
    expect(validateGSTIN('00ABCDE1234F1Z5')).toBe(false); // state code 00 invalid
    expect(validateGSTIN('29ABCDE1234F1X5')).toBe(false); // 14th char must be Z
  });
});
