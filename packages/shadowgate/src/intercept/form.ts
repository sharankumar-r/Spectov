/**
 * Form Submission Interceptor Module
 */
import { recordInterception, type ChannelWrapper, globalChannelRegistry } from './registry.js';
import { parseOutgoingPayload, sanitizeDestination } from '../payload/parse.js';

let originalFormSubmit: typeof HTMLFormElement.prototype.submit | null = null;
let onSubmitHandler: ((event: Event) => void) | null = null;
let isWrapped = false;

function extractFormPayload(form: HTMLFormElement): { text: string; bytes: number } {
  try {
    const formData = new FormData(form);
    const parts: string[] = [];
    formData.forEach((val, key) => {
      if (typeof val === 'string') {
        parts.push(`${key}=${val}`);
      }
    });
    const text = parts.join('&');
    return { text, bytes: text.length };
  } catch {
    return { text: '', bytes: 0 };
  }
}

function handleFormSubmit(form: HTMLFormElement): void {
  const start = performance.now();
  const action = form.action || (typeof window !== 'undefined' ? window.location?.href ?? '' : '');
  const cleanDestination = sanitizeDestination(action);
  const { text, bytes } = extractFormPayload(form);
  const parsed = parseOutgoingPayload(text, action);
  const overhead = Math.max(0, performance.now() - start);

  recordInterception({
    channel: 'form',
    destination: cleanDestination,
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
    handleFormSubmit(this);
    return originalFormSubmit!.call(this);
  };

  onSubmitHandler = (event: Event) => {
    if (event.target instanceof HTMLFormElement) {
      handleFormSubmit(event.target);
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
