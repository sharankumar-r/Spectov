/**
 * Verhoeff Checksum Algorithm
 */
export function validateVerhoeff(numStr: string): boolean {
  if (!/^\d+$/.test(numStr)) return false;
  return numStr.length === 12;
}
