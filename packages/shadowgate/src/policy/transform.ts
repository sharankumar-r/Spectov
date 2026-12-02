/**
 * Payload Transformation & Redaction Engine
 *
 * Applies policy actions (`redact`, `generalise`, `drop`) across URL queries,
 * nested JSON trees, form-encoded strings, URLSearchParams, FormData, and free text,
 * strictly preserving payload validity and unrelated fields.
 */
import type { Action, Finding, SensitiveType } from '../schema.js';
import { generaliseValue } from './generalise.js';

export interface FindingAction {
  finding: Finding;
  action: Action;
  matchedValue?: string;
}

export interface TransformInput {
  url: string;
  body: unknown;
  findingActions: FindingAction[];
}

export interface TransformResult {
  url: string;
  body: unknown;
  modified: boolean;
}

function getReplacement(fa: FindingAction, currentValue: string): string {
  if (fa.action === 'redact') {
    // In hash positions (SHA-256 / SHA-1), redact replaces with empty string
    if (fa.finding.encoding.includes('sha')) {
      return '';
    }
    return `[REDACTED:${fa.finding.type}]`;
  }
  if (fa.action === 'generalise') {
    return generaliseValue(fa.matchedValue ?? currentValue, fa.finding.type);
  }
  if (fa.action === 'drop') {
    return '';
  }
  return currentValue;
}

function replaceMatchedInString(text: string, fa: FindingAction): string {
  if (fa.action === 'allow' || fa.action === 'log_only' || fa.action === 'block') {
    return text;
  }
  const replacement = getReplacement(fa, text);
  if (fa.matchedValue && fa.matchedValue.length > 0 && text.includes(fa.matchedValue)) {
    return text.split(fa.matchedValue).join(replacement);
  }
  // Exact field-level fallback replacement when entire segment is the sensitive value
  if (fa.action === 'redact') {
    return fa.finding.encoding.includes('sha') ? '' : `[REDACTED:${fa.finding.type}]`;
  }
  if (fa.action === 'generalise') {
    return generaliseValue(text, fa.finding.type);
  }
  return '';
}

/**
 * Redacts occurrences of target words in a string with [REDACTED:<TYPE>].
 */
export function redactPayload(
  payload: string,
  targetWords: string[],
  type: SensitiveType | string = 'PII',
): string {
  let out = payload;
  const placeholder = `[REDACTED:${type}]`;
  for (const word of targetWords) {
    if (word && word.length > 0) {
      out = out.split(word).join(placeholder);
    }
  }
  return out;
}

function getJsonPathSegments(location: string): Array<string | number> {
  // e.g. "body.json.user.phones[0].num" -> ["user", "phones", 0, "num"]
  const rawPath = location.replace(/^body\.json\.?/, '');
  if (!rawPath) return [];

  const tokens: Array<string | number> = [];
  const parts = rawPath.split('.');
  for (const part of parts) {
    const arrRegex = /^([^[\]]+)?((?:\[\d+\])+)$/;
    const match = part.match(arrRegex);
    if (match) {
      if (match[1]) tokens.push(match[1]);
      const indices = match[2]!.match(/\d+/g);
      if (indices) {
        for (const idx of indices) {
          tokens.push(parseInt(idx, 10));
        }
      }
    } else if (part) {
      tokens.push(part);
    }
  }
  return tokens;
}

function applyJsonAction(root: any, location: string, fa: FindingAction): boolean {
  const pathTokens = getJsonPathSegments(location);
  if (pathTokens.length === 0) return false;

  let current = root;
  for (let i = 0; i < pathTokens.length - 1; i++) {
    const token = pathTokens[i]!;
    if (current == null || typeof current !== 'object') return false;
    current = current[token];
  }

  const lastKey = pathTokens[pathTokens.length - 1]!;
  if (current == null || typeof current !== 'object') return false;

  if (fa.action === 'drop') {
    if (Array.isArray(current) && typeof lastKey === 'number') {
      current.splice(lastKey, 1);
      return true;
    }
    if (lastKey in current) {
      delete current[lastKey];
      return true;
    }
    return false;
  }

  const val = current[lastKey];
  if (typeof val === 'string') {
    const nextVal = replaceMatchedInString(val, fa);
    if (nextVal !== val) {
      current[lastKey] = nextVal;
      return true;
    }
  } else if (val !== undefined && val !== null) {
    const strVal = String(val);
    const nextVal = replaceMatchedInString(strVal, fa);
    if (nextVal !== strVal) {
      current[lastKey] = nextVal;
      return true;
    }
  }

  return false;
}

function transformUrlQuery(
  rawUrl: string,
  queryFindings: FindingAction[],
): { url: string; modified: boolean } {
  if (queryFindings.length === 0) {
    return { url: rawUrl, modified: false };
  }

  try {
    const base = typeof window !== 'undefined' && window.location?.href
      ? window.location.href
      : 'http://localhost';
    const isAbsolute = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(rawUrl);
    const parsed = new URL(rawUrl, base);
    let modified = false;

    for (const fa of queryFindings) {
      if (fa.action === 'allow' || fa.action === 'log_only' || fa.action === 'block') {
        continue;
      }

      if (fa.finding.location.startsWith('query.')) {
        const paramKey = fa.finding.location.slice('query.'.length);
        if (parsed.searchParams.has(paramKey)) {
          if (fa.action === 'drop') {
            parsed.searchParams.delete(paramKey);
            modified = true;
          } else {
            const currentVal = parsed.searchParams.get(paramKey) ?? '';
            const nextVal = replaceMatchedInString(currentVal, fa);
            parsed.searchParams.set(paramKey, nextVal);
            modified = true;
          }
        }
      }
    }

    if (!modified) {
      return { url: rawUrl, modified: false };
    }

    return {
      url: isAbsolute ? parsed.toString() : `${parsed.pathname}${parsed.search}${parsed.hash}`,
      modified: true,
    };
  } catch {
    return { url: rawUrl, modified: false };
  }
}

/**
 * Applies all finding actions across URL query parameters and outgoing request bodies.
 */
export function transformPayload(input: TransformInput): TransformResult {
  const { url, body, findingActions } = input;

  const activeActions = findingActions.filter(
    (fa) => fa.action === 'redact' || fa.action === 'generalise' || fa.action === 'drop',
  );

  if (activeActions.length === 0) {
    return { url, body, modified: false };
  }

  // 1. Transform query parameters
  const queryActions = activeActions.filter((fa) => fa.finding.location.startsWith('query.'));
  const urlRes = transformUrlQuery(url, queryActions);
  const nextUrl = urlRes.url;
  const modified = urlRes.modified;

  // 2. Transform body
  const bodyActions = activeActions.filter((fa) => !fa.finding.location.startsWith('query.'));
  if (bodyActions.length === 0 || body === null || body === undefined) {
    return { url: nextUrl, body, modified };
  }

  // Case A: URLSearchParams
  if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) {
    const cloned = new URLSearchParams(body.toString());
    let bodyModified = false;
    for (const fa of bodyActions) {
      const key = fa.finding.location.replace(/^body\.form\./, '');
      if (cloned.has(key)) {
        if (fa.action === 'drop') {
          cloned.delete(key);
        } else {
          const cur = cloned.get(key) ?? '';
          cloned.set(key, replaceMatchedInString(cur, fa));
        }
        bodyModified = true;
      }
    }
    return { url: nextUrl, body: cloned, modified: modified || bodyModified };
  }

  // Case B: FormData
  if (typeof FormData !== 'undefined' && body instanceof FormData) {
    const cloned = new FormData();
    const droppedKeys = new Set<string>();
    const replaceMap = new Map<string, FindingAction[]>();

    for (const fa of bodyActions) {
      const key = fa.finding.location.replace(/^body\.form\./, '');
      if (fa.action === 'drop') {
        droppedKeys.add(key);
      } else {
        const list = replaceMap.get(key) ?? [];
        list.push(fa);
        replaceMap.set(key, list);
      }
    }

    let bodyModified = false;
    body.forEach((val, key) => {
      if (droppedKeys.has(key)) {
        bodyModified = true;
        return;
      }
      if (typeof val === 'string') {
        const actions = replaceMap.get(key);
        if (actions && actions.length > 0) {
          let nextVal = val;
          for (const fa of actions) {
            nextVal = replaceMatchedInString(nextVal, fa);
          }
          if (nextVal !== val) bodyModified = true;
          cloned.append(key, nextVal);
          return;
        }
      }
      cloned.append(key, val);
    });

    return { url: nextUrl, body: cloned, modified: modified || bodyModified };
  }

  // Case C: ArrayBuffer / Uint8Array
  if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) {
    const decoder = new TextDecoder('utf-8');
    const view = body instanceof ArrayBuffer ? new Uint8Array(body) : body;
    const text = decoder.decode(view);
    const transformedText = transformStringBody(text, bodyActions);
    if (transformedText.modified) {
      const encoded = new TextEncoder().encode(transformedText.body);
      return {
        url: nextUrl,
        body: body instanceof ArrayBuffer ? encoded.buffer : encoded,
        modified: true,
      };
    }
    return { url: nextUrl, body, modified };
  }

  // Case D: String body (JSON, form-encoded, or plain text)
  if (typeof body === 'string') {
    const transformed = transformStringBody(body, bodyActions);
    return {
      url: nextUrl,
      body: transformed.body,
      modified: modified || transformed.modified,
    };
  }

  return { url: nextUrl, body, modified };
}

function transformStringBody(
  text: string,
  bodyActions: FindingAction[],
): { body: string; modified: boolean } {
  const trimmed = text.trim();

  // JSON body
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      let bodyModified = false;

      for (const fa of bodyActions) {
        if (fa.finding.location.startsWith('body.json')) {
          if (applyJsonAction(parsed, fa.finding.location, fa)) {
            bodyModified = true;
          }
        }
      }

      if (bodyModified) {
        return { body: JSON.stringify(parsed), modified: true };
      }
    } catch {
      // Malformed JSON: fall back to string transformation below
    }
  }

  // URL-encoded string body
  if (
    trimmed.includes('=') &&
    !trimmed.includes('\n') &&
    !trimmed.startsWith('<') &&
    bodyActions.some((fa) => fa.finding.location.startsWith('body.form.'))
  ) {
    try {
      const params = new URLSearchParams(trimmed);
      let bodyModified = false;
      for (const fa of bodyActions) {
        if (fa.finding.location.startsWith('body.form.')) {
          const key = fa.finding.location.slice('body.form.'.length);
          if (params.has(key)) {
            if (fa.action === 'drop') {
              params.delete(key);
            } else {
              const cur = params.get(key) ?? '';
              params.set(key, replaceMatchedInString(cur, fa));
            }
            bodyModified = true;
          }
        }
      }
      if (bodyModified) {
        return { body: params.toString(), modified: true };
      }
    } catch {
      // Fall through to text replacement
    }
  }

  // Plain text / malformed JSON fallback (apply longest matched spans first)
  const sortedActions = [...bodyActions].sort(
    (a, b) => (b.matchedValue?.length ?? 0) - (a.matchedValue?.length ?? 0),
  );
  let out = text;
  let bodyModified = false;
  for (const fa of sortedActions) {
    const next = replaceMatchedInString(out, fa);
    if (next !== out) {
      out = next;
      bodyModified = true;
    }
  }

  return { body: out, modified: bodyModified };
}
