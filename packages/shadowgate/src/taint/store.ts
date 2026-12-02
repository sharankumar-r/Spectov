/**
 * Ephemeral In-Memory Taint Store
 * Manages transient token variants in volatile memory with TTL, capacity limits,
 * and ephemeral HMAC correlation identifiers.
 *
 * NOTE ON PRIVACY & THREAT MODEL:
 * Plain unsalted hashes of emails or phone numbers are vulnerable to dictionary and
 * rainbow table attacks. For that reason, raw unsalted hashes are never persisted,
 * logged, or displayed in the UI as correlators. ShadowGate generates a volatile
 * WebCrypto HMAC key on session startup; ephemeral correlation fingerprints cannot
 * be dictionary-attacked or re-used across page loads.
 */
import type { SensitiveType } from '../schema.js';
import { generateVariants, type TaintVariant, type TransformChain } from './encoders.js';
import { generateEphemeralHmacKey, computeHmacFingerprint } from './fingerprint.js';
import { AhoCorasickAutomaton, type MatchResult } from './ahocorasick.js';

export interface TaintStoreOptions {
  fingerprintTtlMs?: number;
  maxFingerprints?: number;
  hashes?: boolean;
  customTransforms?: TransformChain[];
  maxPerValueBytes?: number;
}

export interface TaintSummaryEntry {
  fingerprint: string;
  type: SensitiveType;
  addedAt: number;
  fields: string[];
  encodings: string[];
}

interface PrimaryEntry {
  id: string; // Ephemeral HMAC fingerprint
  type: SensitiveType;
  addedAt: number;
  variants: TaintVariant[];
}

const DEFAULT_TTL_MS = 30 * 60 * 1000; // 30 minutes
const DEFAULT_MAX_FINGERPRINTS = 1000;
const DEFAULT_PER_VALUE_MAX_BYTES = 1024;

export class TaintStore {
  private automaton = new AhoCorasickAutomaton();
  private entries = new Map<string, PrimaryEntry>();
  private fieldMap = new Map<string, string>(); // fieldId -> rawValue
  private ephemeralKey: CryptoKey | null = null;

  private ttlMs: number;
  private maxEntries: number;
  private hashesEnabled: boolean;
  private customTransforms?: TransformChain[];
  private maxPerValueBytes: number;

  constructor(options?: TaintStoreOptions) {
    this.ttlMs = options?.fingerprintTtlMs ?? DEFAULT_TTL_MS;
    this.maxEntries = options?.maxFingerprints ?? DEFAULT_MAX_FINGERPRINTS;
    this.hashesEnabled = options?.hashes ?? true;
    this.customTransforms = options?.customTransforms;
    this.maxPerValueBytes = options?.maxPerValueBytes ?? DEFAULT_PER_VALUE_MAX_BYTES;
  }

  public async init(): Promise<void> {
    if (!this.ephemeralKey) {
      this.ephemeralKey = await generateEphemeralHmacKey();
    }
  }

  public async getEphemeralFingerprint(value: string): Promise<string> {
    if (!this.ephemeralKey) {
      await this.init();
    }
    return computeHmacFingerprint(this.ephemeralKey!, value);
  }

  /**
   * Taints a sensitive value, generating bounded variants and updating the search automaton.
   */
  public async taint(value: string, type: SensitiveType): Promise<void> {
    if (!value || value.length < 4) return;

    // Bound per-value size to prevent memory blowup
    const processedValue = value.length > this.maxPerValueBytes
      ? value.slice(0, this.maxPerValueBytes)
      : value;

    if (!this.ephemeralKey) {
      await this.init();
    }

    this.purgeExpired();

    // If already exists, refresh timestamp
    const existing = this.entries.get(processedValue);
    if (existing) {
      existing.addedAt = Date.now();
      return;
    }

    let evicted = false;
    // Enforce maxFingerprints size cap (evict oldest)
    if (this.entries.size >= this.maxEntries) {
      let oldestKey: string | null = null;
      let oldestTime = Infinity;
      for (const [key, entry] of this.entries.entries()) {
        if (entry.addedAt < oldestTime) {
          oldestTime = entry.addedAt;
          oldestKey = key;
        }
      }
      if (oldestKey) {
        this.entries.delete(oldestKey);
        evicted = true;
      }
    }

    const id = await this.getEphemeralFingerprint(processedValue);
    const variants = await generateVariants(processedValue, type, {
      hashes: this.hashesEnabled,
      customTransforms: this.customTransforms,
    });

    const newEntry: PrimaryEntry = {
      id,
      type,
      addedAt: Date.now(),
      variants,
    };
    this.entries.set(processedValue, newEntry);

    if (evicted) {
      this.rebuildAutomaton();
    } else {
      this.addEntryVariantsToAutomaton(newEntry);
    }
  }

  /**
   * Updates an observed DOM field. Replaces previous value variants.
   */
  public async updateField(fieldId: string, value: string, type: SensitiveType): Promise<void> {
    const previousValue = this.fieldMap.get(fieldId);
    let deletedPrevious = false;
    if (previousValue && previousValue !== value) {
      this.entries.delete(previousValue);
      deletedPrevious = true;
    }

    if (!value || value.length < 4) {
      this.fieldMap.delete(fieldId);
      this.rebuildAutomaton();
      return;
    }

    this.fieldMap.set(fieldId, value);
    await this.taint(value, type);
    if (deletedPrevious) {
      this.rebuildAutomaton();
    }
  }

  /**
   * Scans text payload using the Aho-Corasick automaton.
   */
  public scan(payload: string): MatchResult[] {
    if (!payload || this.entries.size === 0) return [];
    return this.automaton.search(payload);
  }

  /**
   * Purges entries that have exceeded their TTL.
   */
  public purgeExpired(): void {
    const now = Date.now();
    let hasPurged = false;

    for (const [key, entry] of this.entries.entries()) {
      if (now - entry.addedAt > this.ttlMs) {
        this.entries.delete(key);
        hasPurged = true;
      }
    }

    if (hasPurged) {
      this.rebuildAutomaton();
    }
  }

  private addEntryVariantsToAutomaton(entry: PrimaryEntry): void {
    for (const variant of entry.variants) {
      const isHexHash = variant.encoding.includes('sha256') || variant.encoding.includes('sha1');
      this.automaton.addPattern(variant.value, {
        id: entry.id,
        encoding: variant.encoding,
        type: entry.type,
        caseInsensitive: isHexHash,
      });
    }
  }

  private rebuildAutomaton(): void {
    this.automaton.clear();

    for (const entry of this.entries.values()) {
      this.addEntryVariantsToAutomaton(entry);
    }

    this.automaton.build();
  }

  /**
   * Value-free view of the store for dashboards: type, field ids, variant encodings and a
   * truncated ephemeral HMAC id. Never includes raw values or reusable (unkeyed) hashes.
   */
  public summary(): TaintSummaryEntry[] {
    const fieldsByValue = new Map<string, string[]>();
    for (const [fieldId, value] of this.fieldMap) {
      const list = fieldsByValue.get(value) ?? [];
      list.push(fieldId);
      fieldsByValue.set(value, list);
    }
    return Array.from(this.entries, ([value, entry]) => ({
      fingerprint: entry.id.slice(0, 12),
      type: entry.type,
      addedAt: entry.addedAt,
      fields: fieldsByValue.get(value) ?? [],
      encodings: Array.from(new Set(entry.variants.map((v) => v.encoding))),
    }));
  }

  public size(): number {
    return this.automaton.size();
  }

  public entryCount(): number {
    return this.entries.size;
  }

  public clear(): void {
    this.entries.clear();
    this.fieldMap.clear();
    this.automaton.clear();
  }
}
