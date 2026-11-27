/**
 * Outbound Payload Parser
 * Normalises outgoing bodies (string, URLSearchParams, FormData, JSON, Blob, ArrayBuffer, TypedArrays)
 * and URL query strings into scannable text segments with location labels.
 */

export interface ScannableSegment {
  location: string;
  text: string;
}

export interface ParsedPayload {
  text: string;
  segments: ScannableSegment[];
  inspectable: 'yes' | 'partial' | 'no';
  totalBytes: number;
}

export interface ParseOptions {
  maxPayloadBytes?: number;
}

const DEFAULT_MAX_PAYLOAD_BYTES = 1024 * 1024; // 1MB default bound

/**
 * Extracts destination origin and pathname without query string or hash.
 */
export function sanitizeDestination(url: string | URL): string {
  try {
    const raw = typeof url === 'string' ? url : url.toString();
    const base = typeof window !== 'undefined' && window.location?.href
      ? window.location.href
      : 'http://localhost';
    const parsed = new URL(raw, base);
    return `${parsed.protocol}//${parsed.host}${parsed.pathname}`;
  } catch {
    const rawStr = String(url);
    const withoutHash = rawStr.split('#')[0] ?? '';
    return withoutHash.split('?')[0] ?? '';
  }
}

/**
 * Parses query parameters from URL into location segments like `query.<key>`.
 */
export function parseQuerySegments(url: string | URL): ScannableSegment[] {
  const segments: ScannableSegment[] = [];
  try {
    const raw = typeof url === 'string' ? url : url.toString();
    const base = typeof window !== 'undefined' && window.location?.href
      ? window.location.href
      : 'http://localhost';
    const parsed = new URL(raw, base);
    parsed.searchParams.forEach((val, key) => {
      segments.push({
        location: `query.${key}`,
        text: val,
      });
    });
  } catch {
    // If invalid URL, manually extract query params if present
    const rawStr = String(url);
    const queryIdx = rawStr.indexOf('?');
    if (queryIdx !== -1) {
      const qStr = rawStr.slice(queryIdx + 1).split('#')[0];
      const params = new URLSearchParams(qStr);
      params.forEach((val, key) => {
        segments.push({
          location: `query.${key}`,
          text: val,
        });
      });
    }
  }
  return segments;
}

/**
 * Recursively extracts nested JSON values into segments with location paths.
 */
function extractJsonSegments(data: unknown, prefix: string, segments: ScannableSegment[]): void {
  if (data === null || data === undefined) {
    return;
  }
  if (Array.isArray(data)) {
    data.forEach((item, index) => {
      extractJsonSegments(item, `${prefix}[${index}]`, segments);
    });
  } else if (typeof data === 'object') {
    for (const [key, val] of Object.entries(data)) {
      const path = prefix ? `${prefix}.${key}` : key;
      extractJsonSegments(val, path, segments);
    }
  } else {
    segments.push({
      location: prefix,
      text: String(data),
    });
  }
}

/**
 * Checks if a Blob MIME type is supported for text/structured inspection.
 */
export function isSupportedBlobMime(mimeType: string): boolean {
  if (!mimeType) return true; // Treat empty MIME type as potentially text
  const lower = mimeType.toLowerCase();
  if (
    lower.startsWith('text/') ||
    lower === 'application/json' ||
    lower === 'application/x-www-form-urlencoded' ||
    lower.startsWith('multipart/form-data')
  ) {
    return true;
  }
  return false;
}

/**
 * Synchronous parser for outgoing payloads.
 */
export function parseOutgoingPayload(
  body: unknown,
  url?: string | URL,
  options?: ParseOptions,
): ParsedPayload {
  const maxBytes = options?.maxPayloadBytes ?? DEFAULT_MAX_PAYLOAD_BYTES;
  const segments: ScannableSegment[] = [];
  let inspectable: 'yes' | 'partial' | 'no' = 'yes';
  let totalBytes = 0;
  let fullText = '';

  // 1. Parse URL query params if provided
  if (url) {
    const querySegs = parseQuerySegments(url);
    segments.push(...querySegs);
  }

  // 2. If body is null or undefined
  if (body === null || body === undefined) {
    return {
      text: '',
      segments,
      inspectable: 'yes',
      totalBytes: 0,
    };
  }

  // 3. ReadableStream or streams -> inspectable: 'no'
  if (
    (typeof ReadableStream !== 'undefined' && body instanceof ReadableStream) ||
    (typeof body === 'object' && body !== null && 'getReader' in body)
  ) {
    return {
      text: '',
      segments: [],
      inspectable: 'no',
      totalBytes: 0,
    };
  }

  // 4. URLSearchParams
  if (body instanceof URLSearchParams) {
    fullText = body.toString();
    totalBytes = fullText.length;
    body.forEach((val, key) => {
      segments.push({
        location: `body.form.${key}`,
        text: val,
      });
    });
    return { text: fullText, segments, inspectable: 'yes', totalBytes };
  }

  // 5. FormData
  if (typeof FormData !== 'undefined' && body instanceof FormData) {
    const parts: string[] = [];
    body.forEach((val, key) => {
      if (typeof val === 'string') {
        parts.push(`${key}=${val}`);
        segments.push({
          location: `body.form.${key}`,
          text: val,
        });
      } else if (val instanceof Blob) {
        if (!isSupportedBlobMime(val.type)) {
          inspectable = 'partial';
        }
      }
    });
    fullText = parts.join('&');
    totalBytes = fullText.length;
    return { text: fullText, segments, inspectable, totalBytes };
  }

  // 6. ArrayBuffer or TypedArray
  if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) {
    try {
      const decoder = new TextDecoder('utf-8');
      fullText = decoder.decode(body);
      totalBytes = fullText.length;
      return parseTextContent(fullText, segments, maxBytes);
    } catch {
      return { text: '', segments: [], inspectable: 'no', totalBytes: 0 };
    }
  }

  // 7. Blob
  if (typeof Blob !== 'undefined' && body instanceof Blob) {
    totalBytes = body.size;
    if (!isSupportedBlobMime(body.type)) {
      return { text: '', segments: [], inspectable: 'no', totalBytes };
    }
    // In synchronous parse of Blob, we report supported MIME as yes/partial with empty text
    return { text: '', segments, inspectable: 'yes', totalBytes };
  }

  // 8. Plain String
  if (typeof body === 'string') {
    fullText = body;
    totalBytes = fullText.length;
    return parseTextContent(fullText, segments, maxBytes);
  }

  // 9. Plain JS Object (if passed directly)
  if (typeof body === 'object' && body !== null) {
    if (Object.keys(body).length === 0 && Object.getOwnPropertySymbols(body).length > 0) {
      return { text: '', segments: [], inspectable: 'no', totalBytes: 0 };
    }
    try {
      fullText = JSON.stringify(body);
      if (!fullText) {
        return { text: '', segments: [], inspectable: 'no', totalBytes: 0 };
      }
      totalBytes = fullText.length;
      return parseTextContent(fullText, segments, maxBytes);
    } catch {
      return { text: '', segments: [], inspectable: 'no', totalBytes: 0 };
    }
  }

  return { text: '', segments: [], inspectable: 'no', totalBytes: 0 };
}

/**
 * Parses string text content, attempting JSON parse with fallback to plain text.
 */
function parseTextContent(
  text: string,
  existingSegments: ScannableSegment[],
  maxBytes: number,
): ParsedPayload {
  const segments = [...existingSegments];
  const totalBytes = text.length;
  let inspectable: 'yes' | 'partial' | 'no' = 'yes';
  let processedText = text;

  if (totalBytes > maxBytes) {
    inspectable = 'partial';
    processedText = text.slice(0, maxBytes);
  }

  const trimmed = processedText.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsedJson = JSON.parse(trimmed);
      extractJsonSegments(parsedJson, 'body.json', segments);
      return {
        text: processedText,
        segments,
        inspectable,
        totalBytes,
      };
    } catch {
      // Malformed JSON: fall back to text segment and mark partial
      segments.push({
        location: 'body.text',
        text: processedText,
      });
      return {
        text: processedText,
        segments,
        inspectable: 'partial',
        totalBytes,
      };
    }
  }

  // Handle URL-encoded key-value bodies (e.g. "email=user%40example.com&status=active")
  if (trimmed.includes('=') && !trimmed.includes('\n') && !trimmed.startsWith('<')) {
    try {
      const params = new URLSearchParams(trimmed);
      let count = 0;
      for (const [k, v] of params.entries()) {
        count++;
        segments.push({
          location: `body.form.${k}`,
          text: v,
        });
      }
      if (count > 0) {
        return {
          text: processedText,
          segments,
          inspectable,
          totalBytes,
        };
      }
    } catch {
      // Ignore URLSearchParams parsing failure and fall through
    }
  }

  segments.push({
    location: 'body.text',
    text: processedText,
  });

  return {
    text: processedText,
    segments,
    inspectable,
    totalBytes,
  };
}

/**
 * Asynchronous parser handling Blobs and asynchronous body streams.
 */
export async function parseOutgoingPayloadAsync(
  body: unknown,
  url?: string | URL,
  options?: ParseOptions,
): Promise<ParsedPayload> {
  if (typeof Blob !== 'undefined' && body instanceof Blob) {
    if (!isSupportedBlobMime(body.type)) {
      return { text: '', segments: [], inspectable: 'no', totalBytes: body.size };
    }
    try {
      const text = await body.text();
      const existingSegments = url ? parseQuerySegments(url) : [];
      return parseTextContent(text, existingSegments, options?.maxPayloadBytes ?? DEFAULT_MAX_PAYLOAD_BYTES);
    } catch {
      return { text: '', segments: [], inspectable: 'no', totalBytes: body.size };
    }
  }

  return parseOutgoingPayload(body, url, options);
}
