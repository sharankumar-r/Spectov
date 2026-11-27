/**
 * Ephemeral Token Fingerprint Generator
 * Generates an ephemeral random-key HMAC fingerprint per value.
 * The key is created in volatile memory at initialization and never stored or persisted.
 * Because plain hashes of emails and phone numbers are vulnerable to dictionary / rainbow table attacks,
 * raw unsalted hashes are never stored or exposed as correlators.
 */

/**
 * Generates an ephemeral CryptoKey for HMAC-SHA256 in volatile memory.
 */
export async function generateEphemeralHmacKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey(
    {
      name: 'HMAC',
      hash: 'SHA-256',
    },
    false, // extractable = false (never leaves WebCrypto engine)
    ['sign'],
  );
}

/**
 * Computes a non-reusable HMAC fingerprint for correlation across findings within the session.
 */
export async function computeHmacFingerprint(
  key: CryptoKey,
  value: string,
): Promise<string> {
  const enc = new TextEncoder();
  const data = enc.encode(value);
  const signature = await crypto.subtle.sign('HMAC', key, data);
  const hashArray = Array.from(new Uint8Array(signature));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}
