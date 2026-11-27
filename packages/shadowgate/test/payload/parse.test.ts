import { describe, it, expect } from 'vitest';
import {
  parseOutgoingPayload,
  parseOutgoingPayloadAsync,
  sanitizeDestination,
} from '../../src/payload/parse.js';

describe('Payload Parser (payload/parse.ts)', () => {
  it('parses URL query parameters into location labels without raw destination leakage', () => {
    const url = 'https://analytics.tracker.com/collect?v=1&tid=UA-12345&em=user%40example.com&nested.key=val';
    const dest = sanitizeDestination(url);
    expect(dest).toBe('https://analytics.tracker.com/collect');
    expect(dest).not.toContain('user%40example.com');
    expect(dest).not.toContain('v=1');

    const result = parseOutgoingPayload(null, url);
    expect(result.inspectable).toBe('yes');
    const emSegment = result.segments.find((s) => s.location === 'query.em');
    expect(emSegment).toBeDefined();
    expect(emSegment?.text).toBe('user@example.com');

    const tidSegment = result.segments.find((s) => s.location === 'query.tid');
    expect(tidSegment).toBeDefined();
    expect(tidSegment?.text).toBe('UA-12345');
  });

  it('parses flat and nested JSON objects and arrays with correct location paths', () => {
    const jsonBody = JSON.stringify({
      user: {
        email: 'patient@clinic.org',
        profile: {
          name: 'Jane Doe',
          phones: ['+919876543210', '+919123456789'],
        },
      },
      diagnoses: [
        { code: 'J45', label: 'Asthma' },
        { code: 'E11', label: 'Type 2 Diabetes' },
      ],
      active: true,
      count: 42,
    });

    const result = parseOutgoingPayload(jsonBody);
    expect(result.inspectable).toBe('yes');

    expect(result.segments).toContainEqual({
      location: 'body.json.user.email',
      text: 'patient@clinic.org',
    });
    expect(result.segments).toContainEqual({
      location: 'body.json.user.profile.name',
      text: 'Jane Doe',
    });
    expect(result.segments).toContainEqual({
      location: 'body.json.user.profile.phones[0]',
      text: '+919876543210',
    });
    expect(result.segments).toContainEqual({
      location: 'body.json.user.profile.phones[1]',
      text: '+919123456789',
    });
    expect(result.segments).toContainEqual({
      location: 'body.json.diagnoses[0].code',
      text: 'J45',
    });
    expect(result.segments).toContainEqual({
      location: 'body.json.diagnoses[0].label',
      text: 'Asthma',
    });
    expect(result.segments).toContainEqual({
      location: 'body.json.diagnoses[1].label',
      text: 'Type 2 Diabetes',
    });
  });

  it('parses URLSearchParams into body.form locations', () => {
    const params = new URLSearchParams();
    params.set('email', 'alice@test.com');
    params.set('symptoms', 'fever and cough');

    const result = parseOutgoingPayload(params);
    expect(result.inspectable).toBe('yes');
    expect(result.segments).toContainEqual({
      location: 'body.form.email',
      text: 'alice@test.com',
    });
    expect(result.segments).toContainEqual({
      location: 'body.form.symptoms',
      text: 'fever and cough',
    });
  });

  it('parses FormData into body.form locations', () => {
    const fd = new FormData();
    fd.append('username', 'user123');
    fd.append('symptoms', 'acute migraine');

    const result = parseOutgoingPayload(fd);
    expect(result.inspectable).toBe('yes');
    expect(result.segments).toContainEqual({
      location: 'body.form.username',
      text: 'user123',
    });
    expect(result.segments).toContainEqual({
      location: 'body.form.symptoms',
      text: 'acute migraine',
    });
  });

  it('parses raw plain text strings into body.text', () => {
    const raw = 'Simple raw log message without json';
    const result = parseOutgoingPayload(raw);
    expect(result.inspectable).toBe('yes');
    expect(result.segments).toContainEqual({
      location: 'body.text',
      text: raw,
    });
  });

  it('parses ArrayBuffer and Uint8Array payloads', () => {
    const text = JSON.stringify({ key: 'buffer_value' });
    const buffer = new TextEncoder().encode(text).buffer;

    const result = parseOutgoingPayload(buffer);
    expect(result.inspectable).toBe('yes');
    expect(result.segments).toContainEqual({
      location: 'body.json.key',
      text: 'buffer_value',
    });

    const uint8 = new Uint8Array(buffer);
    const result2 = parseOutgoingPayload(uint8);
    expect(result2.inspectable).toBe('yes');
    expect(result2.segments).toContainEqual({
      location: 'body.json.key',
      text: 'buffer_value',
    });
  });

  it('parses Blobs with supported MIME types (JSON, text) and rejects unsupported types', async () => {
    // Supported: application/json
    const jsonBlob = new Blob([JSON.stringify({ secret: 'blob_json_value' })], {
      type: 'application/json',
    });
    const res1 = await parseOutgoingPayloadAsync(jsonBlob);
    expect(res1.inspectable).toBe('yes');
    expect(res1.segments).toContainEqual({
      location: 'body.json.secret',
      text: 'blob_json_value',
    });

    // Supported: text/plain
    const textBlob = new Blob(['plain text in blob'], { type: 'text/plain' });
    const res2 = await parseOutgoingPayloadAsync(textBlob);
    expect(res2.inspectable).toBe('yes');
    expect(res2.segments).toContainEqual({
      location: 'body.text',
      text: 'plain text in blob',
    });

    // Unsupported: image/png -> inspectable: 'no', never reported as safe
    const binaryBlob = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], {
      type: 'image/png',
    });
    const res3 = await parseOutgoingPayloadAsync(binaryBlob);
    expect(res3.inspectable).toBe('no');
    expect(res3.segments).toHaveLength(0);
  });

  it('does not crash on malformed JSON; falls back to text and marks inspectable: partial', () => {
    const malformed = '{"user": "unclosed_string, 12345: [broken';
    const result = parseOutgoingPayload(malformed);
    expect(result.inspectable).toBe('partial');
    expect(result.segments).toContainEqual({
      location: 'body.text',
      text: malformed,
    });
  });

  it('bounds processing with maxPayloadBytes (marks partial and truncates processing)', () => {
    const maxBytes = 1000;
    const largePayload = 'A'.repeat(5000);
    const result = parseOutgoingPayload(largePayload, undefined, { maxPayloadBytes: maxBytes });

    expect(result.inspectable).toBe('partial');
    expect(result.totalBytes).toBe(5000);
    // Segment text should be bounded to maxBytes
    expect(result.segments[0].text.length).toBeLessThanOrEqual(maxBytes);
  });

  it('reports ReadableStream and unknown unsupported types as inspectable: no', () => {
    // ReadableStream mock
    const stream = new ReadableStream();
    const result = parseOutgoingPayload(stream);
    expect(result.inspectable).toBe('no');
    expect(result.segments).toHaveLength(0);

    // Opaque object
    const opaque = { [Symbol('opaque')]: true };
    const result2 = parseOutgoingPayload(opaque);
    expect(result2.inspectable).toBe('no');
  });
});
