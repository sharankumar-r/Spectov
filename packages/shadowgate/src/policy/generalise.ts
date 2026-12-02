/**
 * Data Generalisation Transformations
 *
 * Redacts precision while preserving privacy-safe utility:
 * - DOB -> age band (under-18, 18-24, 25-34, 35-44, 45-54, 55-64, 65+)
 * - ADDRESS -> city only
 * - PHONE_IN -> keep last 2 digits (e.g., ********10)
 */
import type { SensitiveType } from '../schema.js';

const MONTH_MAP: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

function computeAgeBand(birthDate: Date): string {
  const today = new Date();
  let age = today.getFullYear() - birthDate.getFullYear();
  const monthDiff = today.getMonth() - birthDate.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
    age--;
  }

  if (age < 18) return 'under-18';
  if (age <= 24) return '18-24';
  if (age <= 34) return '25-34';
  if (age <= 44) return '35-44';
  if (age <= 54) return '45-54';
  if (age <= 64) return '55-64';
  return '65+';
}

function generaliseDOB(val: string): string {
  const trimmed = val.trim();

  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = trimmed.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (dmy && dmy[1] && dmy[2] && dmy[3]) {
    const day = parseInt(dmy[1], 10);
    const month = parseInt(dmy[2], 10) - 1;
    const year = parseInt(dmy[3], 10);
    const date = new Date(year, month, day);
    if (!Number.isNaN(date.getTime())) {
      return computeAgeBand(date);
    }
  }

  // DD Mon YYYY
  const dMonY = trimmed.match(/^(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})$/);
  if (dMonY && dMonY[1] && dMonY[2] && dMonY[3]) {
    const day = parseInt(dMonY[1], 10);
    const month = MONTH_MAP[dMonY[2].toLowerCase()];
    const year = parseInt(dMonY[3], 10);
    if (month !== undefined) {
      const date = new Date(year, month, day);
      if (!Number.isNaN(date.getTime())) {
        return computeAgeBand(date);
      }
    }
  }

  // ISO YYYY-MM-DD
  const ymd = trimmed.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/);
  if (ymd && ymd[1] && ymd[2] && ymd[3]) {
    const date = new Date(parseInt(ymd[1], 10), parseInt(ymd[2], 10) - 1, parseInt(ymd[3], 10));
    if (!Number.isNaN(date.getTime())) {
      return computeAgeBand(date);
    }
  }

  return '[GENERALISED:AGE_BAND]';
}

const KNOWN_INDIAN_CITIES = [
  'Bengaluru', 'Bangalore', 'Mumbai', 'Delhi', 'New Delhi', 'Chennai',
  'Hyderabad', 'Pune', 'Kolkata', 'Ahmedabad', 'Jaipur', 'Surat',
  'Lucknow', 'Kochi', 'Chandigarh', 'Indore', 'Nagpur', 'Coimbatore',
];

function generaliseAddress(val: string): string {
  const trimmed = val.trim();

  // Check known Indian cities directly
  for (const city of KNOWN_INDIAN_CITIES) {
    const regex = new RegExp(`\\b${city}\\b`, 'i');
    if (regex.test(trimmed)) {
      return city;
    }
  }

  // Comma-separated fallback: extract city token (strip PIN code and state suffix)
  const parts = trimmed.split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) {
    const last = parts[parts.length - 1] ?? '';
    const cleanedLast = last.replace(/\b\d{6}\b/g, '').trim();
    if (cleanedLast && parts.length === 2) {
      return cleanedLast;
    }
    const candidate = parts[parts.length - 2] ?? cleanedLast;
    return candidate.replace(/\b\d{6}\b/g, '').trim() || '[GENERALISED:CITY]';
  }

  return '[GENERALISED:CITY]';
}

function generalisePhone(val: string): string {
  const digits = val.replace(/\D/g, '');
  if (digits.length < 2) {
    return '**********';
  }
  const lastTwo = digits.slice(-2);
  return `********${lastTwo}`;
}

/**
 * Generalises a sensitive value according to its category while stripping identifiable prefixes.
 */
export function generaliseValue(val: string, type: SensitiveType): string {
  switch (type) {
    case 'DOB':
      return generaliseDOB(val);
    case 'ADDRESS':
      return generaliseAddress(val);
    case 'PHONE_IN':
      return generalisePhone(val);
    case 'EMAIL': {
      const atIdx = val.indexOf('@');
      if (atIdx !== -1) {
        return `***${val.slice(atIdx)}`;
      }
      return '[GENERALISED:EMAIL]';
    }
    default:
      return `[GENERALISED:${type}]`;
  }
}
