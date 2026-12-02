import { validateVerhoeff } from './verhoeff.js';
import { validateLuhn } from './luhn.js';
import { validateGSTIN } from './gstin.js';
import type { SensitiveType } from '../schema.js';

export interface RecogniserMatch {
  type: SensitiveType;
  confidence: number;
  reason: string;
  matchedText?: string; // used for filtering/allowlist checking internally only
}

/**
 * AADHAAR Recogniser
 * 12 digits (optionally grouped 4-4-4 with spaces or hyphens), first digit 2-9, valid Verhoeff.
 */
export function recogniseAadhaar(text: string): RecogniserMatch | null {
  const trimmed = text.trim();
  const digitsOnly = trimmed.replace(/[\s-]/g, '');
  if (!/^\d{12}$/.test(digitsOnly)) {
    return null;
  }
  // First digit must be 2-9
  const firstDigit = digitsOnly.charAt(0);
  if (firstDigit < '2' || firstDigit > '9') {
    return null;
  }
  // Check Verhoeff
  if (!validateVerhoeff(digitsOnly)) {
    return null;
  }
  return {
    type: 'AADHAAR',
    confidence: 1.0,
    reason: 'Valid 12-digit Aadhaar format with verified Verhoeff checksum',
    matchedText: trimmed,
  };
}

/**
 * PAN Recogniser
 * [A-Z]{5}[0-9]{4}[A-Z] (uppercase only)
 */
export function recognisePAN(text: string): RecogniserMatch | null {
  const trimmed = text.trim();
  if (/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(trimmed)) {
    return {
      type: 'PAN',
      confidence: 0.95,
      reason: 'Valid Permanent Account Number (PAN) structure',
      matchedText: trimmed,
    };
  }
  return null;
}

/**
 * GSTIN Recogniser
 * 15 characters, mod-36 checksum verified.
 */
export function recogniseGSTIN(text: string): RecogniserMatch | null {
  const trimmed = text.trim();
  if (validateGSTIN(trimmed)) {
    return {
      type: 'GSTIN',
      confidence: 1.0,
      reason: 'Valid 15-character GSTIN with verified modulo-36 checksum',
      matchedText: trimmed,
    };
  }
  return null;
}

/**
 * IFSC Recogniser
 * [A-Z]{4}0[A-Z0-9]{6} (5th character must be literal '0')
 */
export function recogniseIFSC(text: string): RecogniserMatch | null {
  const trimmed = text.trim();
  if (/^[A-Z]{4}0[A-Z0-9]{6}$/.test(trimmed)) {
    return {
      type: 'IFSC',
      confidence: 0.95,
      reason: 'Valid Indian Financial System Code (IFSC) format',
      matchedText: trimmed,
    };
  }
  return null;
}

/**
 * UPI ID Recogniser
 * localpart@handle where handle is letters-only provider name (no dot in the handle, distinct from email).
 */
export function recogniseUPI(text: string): RecogniserMatch | null {
  const trimmed = text.trim();
  // Ensure localpart is at least 2 chars, handle is letters only (no dot, at least 2 chars)
  if (/^[a-zA-Z0-9.\-_]{2,}@[a-zA-Z]{2,15}$/.test(trimmed)) {
    // If the handle contains a dot, it is an email domain, not UPI
    const parts = trimmed.split('@');
    if (parts.length === 2 && !parts[1]?.includes('.')) {
      return {
        type: 'UPI',
        confidence: 0.95,
        reason: 'Valid UPI virtual payment address with provider handle',
        matchedText: trimmed,
      };
    }
  }
  return null;
}

/**
 * Email Recogniser
 * Standard email: localpart@domain.tld (domain MUST contain at least one dot)
 * Supports internationalized/Unicode email addresses (RFC 6530/6531).
 */
export function recogniseEmail(text: string): RecogniserMatch | null {
  const trimmed = text.trim();
  // Standard RFC-aligned email regex with mandatory dot in domain and unicode support
  if (/^[\p{L}0-9._%+-]+@[\p{L}0-9.-]+\.[\p{L}]{2,}$/u.test(trimmed)) {
    return {
      type: 'EMAIL',
      confidence: 0.95,
      reason: 'Valid email address format',
      matchedText: trimmed,
    };
  }
  return null;
}

/**
 * Indian Mobile Recogniser (PHONE_IN)
 * Optional +91, 91 or 0, then [6-9] followed by 9 digits (tolerating spaces and punctuation).
 */
export function recognisePhoneIN(text: string): RecogniserMatch | null {
  const trimmed = text.trim();
  // Reject if it contains alphabetic characters
  if (/[a-zA-Z]/.test(trimmed)) return null;

  // Normalize delimiters
  const digits = trimmed.replace(/[\s\-.()+]/g, '');

  let nationalNumber = '';
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    nationalNumber = digits;
  } else if (digits.length === 11 && digits.startsWith('0') && /^[6-9]\d{9}$/.test(digits.slice(1))) {
    nationalNumber = digits.slice(1);
  } else if (digits.length === 12 && digits.startsWith('91') && /^[6-9]\d{9}$/.test(digits.slice(2))) {
    nationalNumber = digits.slice(2);
  }

  if (nationalNumber) {
    return {
      type: 'PHONE_IN',
      confidence: 0.9,
      reason: 'Valid Indian mobile phone number (10 digits starting 6-9)',
      matchedText: trimmed,
    };
  }
  return null;
}

/**
 * Card Recogniser (CARD)
 * 13-19 digits with valid Luhn check.
 */
export function recogniseCard(text: string): RecogniserMatch | null {
  const trimmed = text.trim();
  // Allow digits with spaces or hyphens
  if (/[a-zA-Z]/.test(trimmed)) return null;
  const digits = trimmed.replace(/[\s-]/g, '');
  if (/^\d{13,19}$/.test(digits) && validateLuhn(digits)) {
    return {
      type: 'CARD',
      confidence: 0.95,
      reason: 'Valid payment card number with verified Luhn checksum',
      matchedText: trimmed,
    };
  }
  return null;
}

/**
 * DOB Recogniser (DOB)
 * Common Indian date formats: DD/MM/YYYY, DD-MM-YYYY, DD Mon YYYY.
 */
const MONTH_NAMES: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

export function recogniseDOB(text: string): RecogniserMatch | null {
  const trimmed = text.trim();

  // Pattern 1: DD/MM/YYYY or DD-MM-YYYY
  const numMatch = trimmed.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (numMatch && numMatch[1] && numMatch[2] && numMatch[3]) {
    const day = parseInt(numMatch[1], 10);
    const month = parseInt(numMatch[2], 10);
    const year = parseInt(numMatch[3], 10);

    if (day >= 1 && day <= 31 && month >= 1 && month <= 12 && year >= 1900 && year <= 2099) {
      return {
        type: 'DOB',
        confidence: 0.85,
        reason: 'Date of birth pattern in DD/MM/YYYY format',
        matchedText: trimmed,
      };
    }
  }

  // Pattern 2: DD Mon YYYY (e.g. "01 Jan 2000" or "15 Oct 1985")
  const monMatch = trimmed.match(/^(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})$/);
  if (monMatch && monMatch[1] && monMatch[2] && monMatch[3]) {
    const day = parseInt(monMatch[1], 10);
    const monKey = monMatch[2].toLowerCase();
    const month = MONTH_NAMES[monKey];
    const year = parseInt(monMatch[3], 10);

    if (month && day >= 1 && day <= 31 && year >= 1900 && year <= 2099) {
      return {
        type: 'DOB',
        confidence: 0.85,
        reason: 'Date of birth pattern in DD Mon YYYY format',
        matchedText: trimmed,
      };
    }
  }

  return null;
}

/**
 * Scan free text for any deterministic recognisers.
 * Extracts candidate tokens and returns recognized matches.
 */
export function scanTextRecognisers(text: string): RecogniserMatch[] {
  const matches: RecogniserMatch[] = [];

  // 1. Email pattern in free text (with unicode support)
  const emailRegex = /[\p{L}0-9._%+-]+@[\p{L}0-9.-]+\.[\p{L}]{2,}/gu;
  let emailMatch: RegExpExecArray | null;
  while ((emailMatch = emailRegex.exec(text)) !== null) {
    const token = emailMatch[0];
    const rec = recogniseEmail(token);
    if (rec) matches.push(rec);
  }

  // 2. UPI pattern in free text (ensure distinct from email; negative lookahead prevents dot or extension)
  const upiRegex = /\b[a-zA-Z0-9.\-_]{2,}@[a-zA-Z]{2,15}\b(?![.\w])/g;
  let upiMatch: RegExpExecArray | null;
  while ((upiMatch = upiRegex.exec(text)) !== null) {
    const token = upiMatch[0];
    if (!token.split('@')[1]?.includes('.')) {
      const rec = recogniseUPI(token);
      if (rec) matches.push(rec);
    }
  }

  // 3. GSTIN pattern in free text
  const gstinRegex = /\b[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/g;
  let gstinM: RegExpExecArray | null;
  while ((gstinM = gstinRegex.exec(text)) !== null) {
    const rec = recogniseGSTIN(gstinM[0]);
    if (rec) matches.push(rec);
  }

  // 4. PAN pattern in free text
  const panRegex = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/g;
  let panM: RegExpExecArray | null;
  while ((panM = panRegex.exec(text)) !== null) {
    // Avoid re-matching PAN if it's already part of a GSTIN
    const token = panM[0];
    const rec = recognisePAN(token);
    if (rec && !matches.some((m) => m.type === 'GSTIN' && m.matchedText?.includes(token))) {
      matches.push(rec);
    }
  }

  // 5. IFSC pattern in free text
  const ifscRegex = /\b[A-Z]{4}0[A-Z0-9]{6}\b/g;
  let ifscM: RegExpExecArray | null;
  while ((ifscM = ifscRegex.exec(text)) !== null) {
    const rec = recogniseIFSC(ifscM[0]);
    if (rec) matches.push(rec);
  }

  // 6. Aadhaar numbers (with optional spaces or dashes; not part of hyphenated alphanumeric codes)
  const aadhaarRegex = /(?<![a-zA-Z0-9_-])[2-9]\d{3}[\s-]?[0-9]{4}[\s-]?[0-9]{4}(?![a-zA-Z0-9_-])/g;
  let aadhaarM: RegExpExecArray | null;
  while ((aadhaarM = aadhaarRegex.exec(text)) !== null) {
    const rec = recogniseAadhaar(aadhaarM[0]);
    if (rec) matches.push(rec);
  }

  // 7. Card numbers (13-19 digits with spaces/dashes; not part of alphanumeric codes)
  const cardRegex = /(?<![a-zA-Z0-9_-])(?:\d{4}[\s-]?){3,4}\d{1,4}(?![a-zA-Z0-9_-])/g;
  let cardM: RegExpExecArray | null;
  while ((cardM = cardRegex.exec(text)) !== null) {
    const rec = recogniseCard(cardM[0]);
    if (rec) matches.push(rec);
  }

  // 8. Phone numbers (+91 / 0 followed by 10 digits; never inside longer numeric timestamps/IDs)
  const phoneRegex = /(?<![0-9A-Za-z])(?:\+91[\s.-]?|91[\s.-]?|0)?[6-9]\d{4}[\s.-]?\d{5}\b/g;
  let phoneM: RegExpExecArray | null;
  while ((phoneM = phoneRegex.exec(text)) !== null) {
    const rec = recognisePhoneIN(phoneM[0]);
    if (rec) matches.push(rec);
  }

  return matches;
}

/**
 * Scan deterministic recognisers on a single token or string
 */
export function scanDeterministicRecognisers(token: string): RecogniserMatch[] {
  const directMatches: RecogniserMatch[] = [];

  const email = recogniseEmail(token);
  if (email) directMatches.push(email);

  const upi = recogniseUPI(token);
  if (upi) directMatches.push(upi);

  const aadhaar = recogniseAadhaar(token);
  if (aadhaar) directMatches.push(aadhaar);

  const pan = recognisePAN(token);
  if (pan) directMatches.push(pan);

  const gstin = recogniseGSTIN(token);
  if (gstin) directMatches.push(gstin);

  const ifsc = recogniseIFSC(token);
  if (ifsc) directMatches.push(ifsc);

  const phone = recognisePhoneIN(token);
  if (phone) directMatches.push(phone);

  const card = recogniseCard(token);
  if (card) directMatches.push(card);

  const dob = recogniseDOB(token);
  if (dob) directMatches.push(dob);

  if (directMatches.length > 0) {
    return directMatches;
  }

  // Fall back to scanning free text substring matches
  return scanTextRecognisers(token);
}
