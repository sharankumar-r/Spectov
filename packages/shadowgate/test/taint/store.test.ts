import { describe, it, expect } from 'vitest';
import { TaintStore } from '../../src/taint/store.js';

describe('Ephemeral In-Memory TaintStore (Phase 3)', () => {
  it('generates non-reusable ephemeral HMAC fingerprints that change when key changes', async () => {
    const store1 = new TaintStore();
    await store1.init();

    const store2 = new TaintStore();
    await store2.init();

    const value = 'patient.confidential@clinic.com';
    const fp1 = await store1.getEphemeralFingerprint(value);
    const fp2 = await store2.getEphemeralFingerprint(value);

    // Both should be valid hex strings
    expect(fp1).toHaveLength(64);
    expect(fp2).toHaveLength(64);

    // Ephemeral key generated per store instance -> fingerprints are non-reusable across page loads
    expect(fp1).not.toBe(fp2);

    // Same store produces identical fingerprint for the same value
    const fp1Repeat = await store1.getEphemeralFingerprint(value);
    expect(fp1Repeat).toBe(fp1);
  });

  it('expires entries older than configured TTL (fingerprintTtlMs)', async () => {
    const store = new TaintStore({ fingerprintTtlMs: 50 }); // 50ms TTL
    await store.init();

    await store.taint('patient.doe@clinic.org', 'EMAIL');
    expect(store.size()).toBeGreaterThan(0);

    // Immediately searchable
    const matchesBefore = store.scan('patient.doe@clinic.org');
    expect(matchesBefore.length).toBeGreaterThan(0);

    // Wait past TTL
    await new Promise((r) => setTimeout(r, 70));

    // After TTL, cleanup removes expired entries
    store.purgeExpired();
    expect(store.size()).toBe(0);

    const matchesAfter = store.scan('patient.doe@clinic.org');
    expect(matchesAfter.length).toBe(0);
  });

  it('clear() removes all in-memory entries and resets automaton', async () => {
    const store = new TaintStore();
    await store.init();

    await store.taint('alice@hospital.net', 'EMAIL');
    await store.taint('SuperSecretPassword123', 'PASSWORD');
    expect(store.size()).toBeGreaterThan(0);

    store.clear();
    expect(store.size()).toBe(0);

    const matches = store.scan('alice@hospital.net and SuperSecretPassword123');
    expect(matches).toHaveLength(0);
  });

  it('enforces maxFingerprints size cap by evicting oldest entries without memory exhaustion', async () => {
    const maxEntries = 5;
    const store = new TaintStore({ maxFingerprints: maxEntries });
    await store.init();

    for (let i = 0; i < 15; i++) {
      await store.taint(`user${i}@clinic.example.com`, 'EMAIL');
    }

    // Number of active primary entries must not exceed maxFingerprints
    expect(store.entryCount()).toBeLessThanOrEqual(maxEntries);

    // Oldest entry should have been evicted
    const oldMatches = store.scan('user0@clinic.example.com');
    expect(oldMatches).toHaveLength(0);

    // Latest entry should be present
    const latestMatches = store.scan('user14@clinic.example.com');
    expect(latestMatches.length).toBeGreaterThan(0);
  });

  it('bounds oversized values with per-value size cap to prevent memory blowup', async () => {
    const store = new TaintStore();
    await store.init();

    const hugeString = 'X'.repeat(50000);
    await store.taint(hugeString, 'PASSWORD');

    // Should not create massive variants or blow memory
    expect(store.size()).toBeLessThanOrEqual(20);
  });

  it('updating a field replaces its previous value variants in the store', async () => {
    const store = new TaintStore();
    await store.init();

    const fieldKey = 'form-input-email';
    await store.updateField(fieldKey, 'first.email@domain.com', 'EMAIL');

    const firstMatches = store.scan('first.email@domain.com');
    expect(firstMatches.length).toBeGreaterThan(0);

    // User edits input field to new value
    await store.updateField(fieldKey, 'second.email@domain.com', 'EMAIL');

    // Previous value must no longer match
    const oldMatches = store.scan('first.email@domain.com');
    expect(oldMatches).toHaveLength(0);

    // New value matches
    const newMatches = store.scan('second.email@domain.com');
    expect(newMatches.length).toBeGreaterThan(0);
  });
});
