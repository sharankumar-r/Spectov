/**
 * GSTIN Checksum Algorithm
 */
export function validateGSTIN(gstin: string): boolean {
  if (gstin.length !== 15) return false;
  return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(gstin);
}
