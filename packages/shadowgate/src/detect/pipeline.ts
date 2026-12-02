import type { SensitiveType, Finding } from '../schema.js';
import type { ScannableSegment } from '../payload/parse.js';
import { scanDeterministicRecognisers } from './recognisers.js';

export interface CustomRecogniser {
  type: SensitiveType;
  pattern: RegExp;
  confidence?: number;
  reason?: string;
}

export interface DetectorPipelineOptions {
  minConfidence?: number;
  lowConfidenceAction?: 'log_only' | 'allow' | 'redact';
  allowlist?: string[];
  perTypeConfidence?: Partial<Record<SensitiveType, number>>;
  customRecognisers?: CustomRecogniser[];
  maxPayloadBytes?: number;
  onTransientMatch?: (finding: Finding, matchedValue: string) => void;
}

export interface DetectorPipelineResult {
  findings: Finding[];
  enforcedFindings: Finding[];
  lowConfidenceAction: 'log_only' | 'allow' | 'redact';
  inspectable: 'yes' | 'partial' | 'no';
}

const CONTEXTUAL_FIELD_PATTERNS: Array<{ pattern: RegExp; type: SensitiveType; defaultConfidence: number }> = [
  { pattern: /(?:^|[._-])customer_email(?:$|[._-])/i, type: 'EMAIL', defaultConfidence: 0.85 },
  { pattern: /(?:^|[._-])email(?:$|[._-])/i, type: 'EMAIL', defaultConfidence: 0.85 },
  { pattern: /(?:^|[._-])(?:phone|mobile|telephone|cell)(?:$|[._-])/i, type: 'PHONE_IN', defaultConfidence: 0.8 },
  { pattern: /(?:^|[._-])(?:aadhaar|uidai)(?:$|[._-])/i, type: 'AADHAAR', defaultConfidence: 0.8 },
  { pattern: /(?:^|[._-])pan(?:$|[._-])/i, type: 'PAN', defaultConfidence: 0.8 },
  { pattern: /(?:^|[._-])(?:gstin|gst)(?:$|[._-])/i, type: 'GSTIN', defaultConfidence: 0.85 },
  { pattern: /(?:^|[._-])(?:card_num|card_number|credit_card)(?:$|[._-])/i, type: 'CARD', defaultConfidence: 0.85 },
  { pattern: /(?:^|[._-])(?:dob|date_of_birth|birth_date)(?:$|[._-])/i, type: 'DOB', defaultConfidence: 0.8 },
  { pattern: /(?:^|[._-])(?:address|street|shipping_address)(?:$|[._-])/i, type: 'ADDRESS', defaultConfidence: 0.75 },
  { pattern: /(?:^|[._-])(?:password|passwd|secret)(?:$|[._-])/i, type: 'PASSWORD', defaultConfidence: 0.9 },
];

/**
 * Execute the deterministic detector pipeline over scannable payload segments.
 */
export function runDetectorPipeline(
  segments: ScannableSegment[],
  options: DetectorPipelineOptions = {},
): DetectorPipelineResult {
  const minConfidence = options.minConfidence ?? 0.7;
  const lowConfidenceAction = options.lowConfidenceAction ?? 'log_only';
  const allowlistSet = new Set(options.allowlist ?? []);
  const maxPayloadBytes = options.maxPayloadBytes ?? 65536;

  const findings: Finding[] = [];
  const matchedLookup = new WeakMap<Finding, string>();
  let inspectable: 'yes' | 'partial' | 'no' = 'yes';

  for (const segment of segments) {
    let text = segment.text;

    // Check payload bounds
    if (text.length > maxPayloadBytes) {
      text = text.slice(0, maxPayloadBytes);
      inspectable = 'partial';
    }

    // 1. Check allowlist for exact segment value
    if (allowlistSet.has(text.trim())) {
      continue;
    }

    // 2. Custom Configured Regex Recognisers
    if (options.customRecognisers) {
      for (const custom of options.customRecognisers) {
        const m = custom.pattern.exec(text);
        if (m) {
          // Verify allowlist on match
          if (allowlistSet.has(text) || allowlistSet.has(m[0])) continue;

          const finding: Finding = {
            type: custom.type,
            via: 'recogniser',
            encoding: 'raw',
            location: segment.location,
            confidence: custom.confidence ?? 0.9,
            reason: custom.reason ?? `Custom recogniser pattern matched for ${custom.type}`,
          };
          findings.push(finding);
          matchedLookup.set(finding, m[0]);
        }
      }
    }

    // 3. Deterministic Recognisers
    // Check if location represents benign metadata like timestamps, prices, postal codes, or order tracking
    const isTimestampLocation = /(?:createdAt|updatedAt|timestamp|time|date|ts)$/i.test(segment.location);
    const isBenignIdLocation = /(?:order|sku|tracking|product|item)(?:id|code)?$/i.test(segment.location);

    const recMatches = scanDeterministicRecognisers(text);
    for (const match of recMatches) {
      // Ignore if on allowlist (either raw or normalized)
      if (
        match.matchedText &&
        (allowlistSet.has(match.matchedText) ||
          allowlistSet.has(match.matchedText.replace(/[\s-]/g, '')))
      ) {
        continue;
      }

      // Suppress false alarms on timestamps being mistaken for payment cards, DOB, or phone numbers
      if (
        isTimestampLocation &&
        (match.type === 'CARD' || match.type === 'DOB' || match.type === 'PHONE_IN')
      ) {
        continue;
      }

      // Suppress false alarms on order/SKU codes being mistaken for Aadhaar/Phone
      if (isBenignIdLocation && (match.type === 'AADHAAR' || match.type === 'PHONE_IN' || match.type === 'CARD')) {
        continue;
      }

      // Check per-type configured confidence override
      const configuredConfidence = options.perTypeConfidence?.[match.type];
      const finalConfidence = configuredConfidence ?? match.confidence;

      // Ensure no raw value is preserved in the finding or reason
      const finding: Finding = {
        type: match.type,
        via: 'recogniser',
        encoding: 'raw',
        location: segment.location,
        confidence: finalConfidence,
        reason: match.reason,
      };
      findings.push(finding);
      if (match.matchedText) {
        matchedLookup.set(finding, match.matchedText);
      }
    }

    // 4. Contextual Field Name Matching
    // If the location has an explicit sensitive field name, and no finding of that type was already detected
    for (const ctx of CONTEXTUAL_FIELD_PATTERNS) {
      if (ctx.pattern.test(segment.location)) {
        const alreadyDetected = findings.some(
          (f) => f.type === ctx.type && f.location === segment.location,
        );
        if (!alreadyDetected && text.trim().length > 0) {
          const finding: Finding = {
            type: ctx.type,
            via: 'recogniser',
            encoding: 'raw',
            location: segment.location,
            confidence: ctx.defaultConfidence,
            reason: `Contextual field name indicates ${ctx.type}`,
          };
          findings.push(finding);
          matchedLookup.set(finding, text);
        }
      }
    }
  }

  // Deduplicate findings by type + location + transient matched span
  const uniqueFindings: Finding[] = [];
  const seenKey = new Set<string>();
  for (const f of findings) {
    const matchedVal = matchedLookup.get(f) ?? '';
    const key = `${f.type}|${f.location}|${matchedVal}`;
    if (!seenKey.has(key)) {
      seenKey.add(key);
      uniqueFindings.push(f);
      if (matchedVal) {
        options.onTransientMatch?.(f, matchedVal);
      }
    }
  }

  // Separate enforced findings (confidence >= minConfidence) from low-confidence matches
  const enforcedFindings: Finding[] = [];
  for (const f of uniqueFindings) {
    if (f.confidence >= minConfidence) {
      enforcedFindings.push(f);
    }
  }

  return {
    findings: uniqueFindings,
    enforcedFindings,
    lowConfidenceAction,
    inspectable,
  };
}
