/**
 * GSTIN Mod-36 Checksum Algorithm
 *
 * Validates 15-character Indian Goods and Services Tax Identification Numbers (GSTIN)
 * using the official modulo 36 check digit algorithm.
 *
 * Structure:
 * - 2 digits: State code (01-37, 97-99; 00 is invalid)
 * - 10 chars: PAN ([A-Z]{5}[0-9]{4}[A-Z])
 * - 1 char: Entity number (1-9 or A-Z)
 * - 1 char: Constant 'Z'
 * - 1 char: Check character (0-9 or A-Z)
 */

const GSTIN_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function generateGSTINCheckDigit(base14: string): string {
  if (base14.length !== 14) {
    throw new Error('generateGSTINCheckDigit expects a 14-character base GSTIN');
  }

  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const char = base14.charAt(i);
    const charVal = GSTIN_CHARS.indexOf(char);
    if (charVal === -1) {
      throw new Error(`Invalid character '${char}' in base GSTIN`);
    }

    const weight = i % 2 === 0 ? 1 : 2;
    const factor = charVal * weight;
    const quotient = Math.floor(factor / 36);
    const remainder = factor % 36;
    sum += quotient + remainder;
  }

  const checkCode = (36 - (sum % 36)) % 36;
  return GSTIN_CHARS.charAt(checkCode);
}

export function validateGSTIN(gstin: string): boolean {
  if (gstin.length !== 15) {
    return false;
  }

  // Check overall structure
  const gstinRegex = /^(0[1-9]|[1-2][0-9]|3[0-7]|9[7-9])[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
  if (!gstinRegex.test(gstin)) {
    return false;
  }

  const base14 = gstin.slice(0, 14);
  const checkChar = gstin.charAt(14);

  try {
    const expectedCheck = generateGSTINCheckDigit(base14);
    return checkChar === expectedCheck;
  } catch {
    return false;
  }
}
