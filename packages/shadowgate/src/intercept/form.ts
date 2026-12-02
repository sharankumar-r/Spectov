/**
 * Form Submission Interceptor Module
 */
import {
  recordInterception,
  type ChannelWrapper,
  type InterceptionDecision,
  globalChannelRegistry,
} from './registry.js';
import { parseOutgoingPayload, sanitizeDestination } from '../payload/parse.js';

let originalFormSubmit: typeof HTMLFormElement.prototype.submit | null = null;
let onSubmitHandler: ((event: Event) => void) | null = null;
let isWrapped = false;

function extractFormParams(form: HTMLFormElement): { params: URLSearchParams; bytes: number } {
  try {
    const params = new URLSearchParams();
    const formData = new FormData(form);
    formData.forEach((val, key) => {
      if (typeof val === 'string') {
        params.append(key, val);
      }
    });
    const text = params.toString();
    return { params, bytes: text.length };
  } catch {
    return { params: new URLSearchParams(), bytes: 0 };
  }
}

function applyModifiedFormParams(form: HTMLFormElement, decision: InterceptionDecision): void {
  if (decision.modifiedUrl) {
    form.action = decision.modifiedUrl;
  }
  if (decision.modifiedBody instanceof URLSearchParams) {
    const nextParams = decision.modifiedBody;
    for (const el of Array.from(form.elements)) {
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
        if (!el.name) continue;
        if (!nextParams.has(el.name)) {
          el.value = '';
          el.disabled = true;
        } else {
          el.value = nextParams.get(el.name) ?? '';
        }
      }
    }
  }
}

function handleFormSubmit(form: HTMLFormElement): InterceptionDecision {
  const start = performance.now();
  const actionUrl = form.action || (typeof window !== 'undefined' ? window.location?.href ?? '' : '');
  const cleanDestination = sanitizeDestination(actionUrl);
  const { params, bytes } = extractFormParams(form);
  const parsed = parseOutgoingPayload(params, actionUrl);
  const overhead = Math.max(0, performance.now() - start);

  return recordInterception({
    channel: 'form',
    destination: cleanDestination,
    rawUrl: actionUrl,
    rawBody: params,
    bytesBefore: bytes,
    bytesAfter: bytes,
    overheadMs: overhead,
    inspectable: parsed.inspectable,
    segments: parsed.segments,
  });
}

export function interceptForm(): void {
  if (typeof window === 'undefined' || typeof HTMLFormElement === 'undefined') return;
  if (isWrapped) return;

  originalFormSubmit = HTMLFormElement.prototype.submit;

  HTMLFormElement.prototype.submit = function (this: HTMLFormElement) {
    const decision = handleFormSubmit(this);
    if (decision.action === 'block') {
      return;
    }
    if (decision.modified) {
      applyModifiedFormParams(this, decision);
    }
    return originalFormSubmit!.call(this);
  };

  onSubmitHandler = (event: Event) => {
    if (event.target instanceof HTMLFormElement) {
      const decision = handleFormSubmit(event.target);
      if (decision.action === 'block') {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      if (decision.modified) {
        applyModifiedFormParams(event.target, decision);
      }
    }
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('submit', onSubmitHandler, true);
  }

  isWrapped = true;
}

export function restoreForm(): void {
  if (typeof window === 'undefined' || typeof HTMLFormElement === 'undefined') return;
  if (originalFormSubmit) {
    HTMLFormElement.prototype.submit = originalFormSubmit;
    originalFormSubmit = null;
  }
  if (onSubmitHandler && typeof document !== 'undefined') {
    document.removeEventListener('submit', onSubmitHandler, true);
    onSubmitHandler = null;
  }
  isWrapped = false;
}

export const formWrapper: ChannelWrapper = {
  channel: 'form',
  install: interceptForm,
  uninstall: restoreForm,
  isInstalled: () => isWrapped,
};

globalChannelRegistry.register(formWrapper);
