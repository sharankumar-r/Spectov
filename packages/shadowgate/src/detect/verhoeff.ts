/**
 * Verhoeff Checksum Algorithm
 *
 * Implements the D5 dihedral group checksum for validating
 * Indian Aadhaar numbers and check digit calculation.
 */

// Multiplication table d (dihedral group D5)
const d: readonly (readonly number[])[] = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];

// Permutation table p
const p: readonly (readonly number[])[] = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

// Inverse table inv
const inv: readonly number[] = [0, 4, 3, 2, 1, 5, 6, 7, 8, 9];

/**
 * Generate the Verhoeff check digit for a string of digits.
 * Test vector: generateVerhoeffCheckDigit('236') === '3'
 */
export function generateVerhoeffCheckDigit(numStr: string): string {
  if (!/^\d+$/.test(numStr)) {
    throw new Error('generateVerhoeffCheckDigit requires a non-empty string of digits');
  }

  let c = 0;
  const len = numStr.length;

  for (let i = 0; i < len; i++) {
    const digit = parseInt(numStr.charAt(len - 1 - i), 10);
    const permRow = p[(i + 1) % 8];
    const permVal = permRow ? permRow[digit] : undefined;
    if (permVal === undefined) return '';
    const dRow = d[c];
    c = dRow ? (dRow[permVal] ?? 0) : 0;
  }

  return String(inv[c] ?? 0);
}

/**
 * Validate a string of digits using the Verhoeff checksum.
 * Returns true if valid.
 */
export function validateVerhoeff(numStr: string): boolean {
  if (!/^\d+$/.test(numStr) || numStr.length === 0) {
    return false;
  }

  let c = 0;
  const len = numStr.length;

  for (let i = 0; i < len; i++) {
    const digit = parseInt(numStr.charAt(len - 1 - i), 10);
    const permRow = p[i % 8];
    const permVal = permRow ? permRow[digit] : undefined;
    if (permVal === undefined) return false;
    const dRow = d[c];
    c = dRow ? (dRow[permVal] ?? 0) : 0;
  }

  return c === 0;
}
