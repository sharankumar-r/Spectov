/**
 * rrweb Session Replay Adapter
 *
 * Provides `maskInputFn` and `maskTextFn` callbacks compatible with rrweb v1/v2 options,
 * backed by ShadowGate's deterministic recognisers and taint engine.
 * Network replay batches remain protected by ShadowGate's fetch/xhr/beacon interceptors.
 */
import { scanDeterministicRecognisers } from '../detect/recognisers.js';
import { detectFieldType } from '../taint/capture.js';
import { ShadowGate } from '../index.js';
import type { SensitiveType } from '../schema.js';

export interface RrwebAdapterOptions {
  /** Custom taint scanner fallback */
  scanTaint?: (text: string) => Array<{ type: SensitiveType; pattern: string }>;
}

function maskSensitiveSubstrings(text: string, customScanner?: RrwebAdapterOptions['scanTaint']): string {
  if (!text) return text;

  let result = text;

  // 1. Check active taint variants if available
  const taintMatches = customScanner
    ? customScanner(result)
    : ShadowGate.scanTaint(result);

  for (const m of taintMatches) {
    if (m.pattern && result.includes(m.pattern)) {
      result = result.split(m.pattern).join(`[REDACTED:${m.type}]`);
    }
  }

  // 2. Check deterministic recognisers
  const recMatches = scanDeterministicRecognisers(result);
  for (const rec of recMatches) {
    if (rec.matchedText && result.includes(rec.matchedText)) {
      result = result.split(rec.matchedText).join(`[REDACTED:${rec.type}]`);
    }
  }

  return result;
}

/**
 * Factory for rrweb `maskInputFn(text, element)`.
 */
export function createRrwebMaskInputFn(
  options?: RrwebAdapterOptions,
): (text: string, element?: HTMLElement | null) => string {
  return (text: string, element?: HTMLElement | null): string => {
    if (!text) return text;

    // Inspect DOM element metadata first (passwords, email, tel, autocomplete, sensitive field patterns)
    if (element) {
      const detectedType = detectFieldType(element);
      if (detectedType) {
        return `[REDACTED:${detectedType}]`;
      }
      if ('type' in element) {
        const inputType = ((element as HTMLInputElement).type || '').toLowerCase();
        if (inputType === 'password') return '[REDACTED:PASSWORD]';
        if (inputType === 'email') return '[REDACTED:EMAIL]';
        if (inputType === 'tel') return '[REDACTED:PHONE_IN]';
      }
    }

    const masked = maskSensitiveSubstrings(text, options?.scanTaint);
    if (masked !== text && masked.includes('[REDACTED:')) {
      // If whole input value matches single recogniser, return clean placeholder
      const directMatches = scanDeterministicRecognisers(text);
      if (directMatches.length > 0 && directMatches[0]?.matchedText === text.trim()) {
        return `[REDACTED:${directMatches[0].type}]`;
      }
    }
    return masked;
  };
}

/**
 * Factory for rrweb `maskTextFn(text, element)`.
 */
export function createRrwebMaskTextFn(
  options?: RrwebAdapterOptions,
): (text: string, element?: HTMLElement | null) => string {
  return (text: string, _element?: HTMLElement | null): string => {
    if (!text) return text;
    return maskSensitiveSubstrings(text, options?.scanTaint);
  };
}

export const maskInputFn = createRrwebMaskInputFn();
export const maskTextFn = createRrwebMaskTextFn();

/**
 * Generates an rrweb.record() options object configured with ShadowGate privacy masks.
 */
export function createRrwebOptions(options?: RrwebAdapterOptions) {
  return {
    maskInputOptions: {
      password: true,
    },
    maskInputFn: createRrwebMaskInputFn(options),
    maskTextFn: createRrwebMaskTextFn(options),
  };
}

/**
 * Wraps an rrweb.record() function so ShadowGate masking options are automatically injected.
 */
export function wrapRrwebRecord<T extends (opts?: any) => any>(
  recordFn: T,
  adapterOptions?: RrwebAdapterOptions,
): T {
  return ((userOptions: Record<string, any> = {}) => {
    const sgOptions = createRrwebOptions(adapterOptions);
    return recordFn({
      ...sgOptions,
      ...userOptions,
      maskInputOptions: {
        ...sgOptions.maskInputOptions,
        ...(userOptions.maskInputOptions || {}),
      },
      maskInputFn: userOptions.maskInputFn || sgOptions.maskInputFn,
      maskTextFn: userOptions.maskTextFn || sgOptions.maskTextFn,
    });
  }) as T;
}
