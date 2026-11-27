import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { validateVerhoeff, generateVerhoeffCheckDigit } from '../../src/detect/verhoeff.js';

describe('Verhoeff Checksum Algorithm', () => {
  it('generates the correct check digit for test vector "236" -> "3"', () => {
    expect(generateVerhoeffCheckDigit('236')).toBe('3');
  });

  it('validates 12-digit Aadhaar test vectors correctly', () => {
    // 234567890124 is a verified Verhoeff-valid number
    expect(validateVerhoeff('234567890124')).toBe(true);
    // Mutating the check digit makes it invalid
    expect(validateVerhoeff('234567890125')).toBe(false);
  });

  it('rejects non-numeric, empty, or incorrectly sized inputs', () => {
    expect(validateVerhoeff('')).toBe(false);
    expect(validateVerhoeff('12345')).toBe(false);
    expect(validateVerhoeff('23456789012A')).toBe(false);
    expect(validateVerhoeff('2345 6789 0124')).toBe(false); // raw validator expects digits only
  });

  it('property test: appending generated check digit to any 11-digit string always validates', () => {
    fc.assert(
      fc.property(
        fc.stringOf(fc.constantFrom(...'0123456789'.split('')), { minLength: 11, maxLength: 11 }),
        (base11) => {
          const checkDigit = generateVerhoeffCheckDigit(base11);
          const full12 = base11 + checkDigit;
          return validateVerhoeff(full12) === true;
        },
      ),
      { numRuns: 200 },
    );
  });

  it('property test: mutating any single digit in a valid 12-digit string always invalidates it', () => {
    fc.assert(
      fc.property(
        fc.stringOf(fc.constantFrom(...'0123456789'.split('')), { minLength: 11, maxLength: 11 }),
        fc.integer({ min: 0, max: 11 }),
        fc.integer({ min: 1, max: 9 }),
        (base11, mutateIndex, mutateDelta) => {
          const checkDigit = generateVerhoeffCheckDigit(base11);
          const full12 = (base11 + checkDigit).split('');
          const currentDigit = parseInt(full12[mutateIndex]!, 10);
          const newDigit = (currentDigit + mutateDelta) % 10;
          full12[mutateIndex] = String(newDigit);
          const mutated = full12.join('');
          return validateVerhoeff(mutated) === false;
        },
      ),
      { numRuns: 200 },
    );
  });
});
