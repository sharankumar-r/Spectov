/**
 * Taint Encoders & Variant Generators
 * Generates bounded transformation variants for sensitive values (raw, trimmed, case variants,
 * stripped, digits, E.164 phone, URL-encoded, form-encoded, base64, base64url, SHA-256, SHA-1).
 */
import type { SensitiveType } from '../schema.js';

export interface TransformChain {
  name: string;
  transform: (val: string) => string;
}

export interface TaintVariant {
  value: string;
  encoding: string;
}

export interface VariantOptions {
  hashes?: boolean;
  customTransforms?: TransformChain[];
}

/**
 * Computes SHA-256 hex string using WebCrypto crypto.subtle.
 */
export async function computeSha256Hex(value: string): Promise<string> {
  const enc = new TextEncoder();
  const data = enc.encode(value);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Computes SHA-1 hex string using WebCrypto crypto.subtle.
 */
export async function computeSha1Hex(value: string): Promise<string> {
  const enc = new TextEncoder();
  const data = enc.encode(value);
  const hashBuffer = await crypto.subtle.digest('SHA-1', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Helper to encode string to Base64 in isomorphic environment (Node & Browser).
 */
function toBase64(value: string): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(value, 'utf-8').toString('base64');
  }
  return btoa(unescape(encodeURIComponent(value)));
}

/**
 * Generates all bounded variants for a protected value.
 * Values shorter than 4 characters are never tainted.
 */
export async function generateVariants(
  value: string,
  type: SensitiveType,
  options?: VariantOptions,
): Promise<TaintVariant[]> {
  if (!value || value.length < 4) {
    return [];
  }

  const variants: TaintVariant[] = [];
  const seen = new Set<string>();

  const addVariant = (val: string, encoding: string) => {
    const key = `${encoding}:${val}`;
    if (val && val.length >= 4 && !seen.has(key)) {
      seen.add(key);
      variants.push({ value: val, encoding });
    }
  };

  // 1. Raw
  addVariant(value, 'raw');

  // 2. Trimmed
  const trimmed = value.trim();
  addVariant(trimmed, 'trimmed');

  // 3. Lowercase & Uppercase
  const lower = trimmed.toLowerCase();
  addVariant(lower, 'lowercase');
  const upper = trimmed.toUpperCase();
  addVariant(upper, 'uppercase');

  // 4. Whitespace and punctuation stripped
  const stripped = trimmed.replace(/[\s\-_.()+/\\#@,]/g, '');
  addVariant(stripped, 'stripped');

  // 5. Digits-only (for phones, cards, and national IDs)
  const digitsOnly = trimmed.replace(/\D/g, '');
  if (digitsOnly.length >= 4) {
    addVariant(digitsOnly, 'digits');
  }

  // 6. E.164 phone formats
  if (type === 'PHONE_IN' || (digitsOnly.length >= 10 && digitsOnly.length <= 13)) {
    if (digitsOnly.length === 10) {
      addVariant(`+91${digitsOnly}`, 'e164');
      addVariant(`91${digitsOnly}`, 'e164');
    } else if (digitsOnly.length === 12 && digitsOnly.startsWith('91')) {
      addVariant(`+${digitsOnly}`, 'e164');
      addVariant(digitsOnly.slice(2), 'digits');
    }
  }

  // 7. URL-encoded (encodeURIComponent)
  const urlEnc = encodeURIComponent(trimmed);
  if (urlEnc !== trimmed) {
    addVariant(urlEnc, 'urlenc');
  }

  // 8. Form-encoded (+ for spaces)
  if (trimmed.includes(' ')) {
    const formEnc = trimmed.replace(/ /g, '+');
    addVariant(formEnc, 'form');
  }

  // 9. Base64 and Base64url
  try {
    const b64 = toBase64(trimmed);
    addVariant(b64, 'base64');
    const b64url = b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    addVariant(b64url, 'base64url');
  } catch {
    // Ignore encoding errors for exotic strings
  }

  // 10. Known unsalted cryptographic hashes (SHA-256 and SHA-1)
  // Enabled by transforms.hashes (default true)
  if (options?.hashes !== false) {
    try {
      // Normalised SHA-256 (lowercase + trimmed, as Meta/Google hash personal identifiers)
      const sha256Norm = await computeSha256Hex(lower);
      addVariant(sha256Norm, 'sha256_normalized');

      // Raw SHA-256
      const sha256Raw = await computeSha256Hex(value);
      addVariant(sha256Raw, 'sha256_raw');

      // Normalized digits-only & E.164 phone SHA-256 (Meta/TikTok phone hashing normalises to digits only)
      if (type === 'PHONE_IN' && digitsOnly.length >= 10) {
        addVariant(await computeSha256Hex(digitsOnly), 'sha256_normalized');
        if (digitsOnly.length === 10) {
          addVariant(await computeSha256Hex(`91${digitsOnly}`), 'sha256_normalized');
          addVariant(await computeSha256Hex(`+91${digitsOnly}`), 'sha256_normalized');
        }
      }

      // SHA-1 hex
      const sha1 = await computeSha1Hex(lower);
      addVariant(sha1, 'sha1');
    } catch {
      // Ignore subtle crypto unavailable errors
    }
  }

  // 11. Application registered transform chains
  if (options?.customTransforms && options.customTransforms.length > 0) {
    let currentVal = trimmed;
    for (const step of options.customTransforms) {
      try {
        currentVal = step.transform(currentVal);
        addVariant(currentVal, `custom:${step.name}`);
      } catch {
        break;
      }
    }
  }

  return variants;
}
