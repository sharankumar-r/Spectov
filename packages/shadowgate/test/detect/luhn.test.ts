import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { validateLuhn } from '../../src/detect/luhn.js';

describe('Luhn Checksum Algorithm', () => {
  it('validates 16-digit card test vectors correctly', () => {
    expect(validateLuhn('4111111111111111')).toBe(true);
    expect(validateLuhn('4111111111111112')).toBe(false);
  });

  it('enforces 13-19 digit card length boundaries', () => {
    // 12 digits: too short
    expect(validateLuhn('411111111111')).toBe(false);
    // 20 digits: too long
    expect(validateLuhn('41111111111111111111')).toBe(false);
  });

  it('handles formatted numbers with spaces and dashes', () => {
    expect(validateLuhn('4111 1111 1111 1111')).toBe(true);
    expect(validateLuhn('4111-1111-1111-1111')).toBe(true);
    expect(validateLuhn('4111-1111-1111-1112')).toBe(false);
  });

  it('property test: mutating any single digit in a valid card number invalidates it', () => {
    // Valid 16-digit base card
    const validCard = '4111111111111111';
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 15 }),
        fc.integer({ min: 1, max: 9 }),
        (mutateIndex, mutateDelta) => {
          const digits = validCard.split('');
          const current = parseInt(digits[mutateIndex]!, 10);
          digits[mutateIndex] = String((current + mutateDelta) % 10);
          return validateLuhn(digits.join('')) === false;
        },
      ),
      { numRuns: 100 },
    );
  });
});
