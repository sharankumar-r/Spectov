/**
 * DOM Sensitive Field Capture & MutationObserver
 * Bounded observation of designated and auto-detected sensitive input fields.
 * No global keystroke collection; unregistered, unmatched fields are strictly ignored.
 */
import type { SensitiveType } from '../schema.js';

export interface ObserveOptions {
  sensitiveFieldSelectors?: string[];
  onCapture: (value: string, type: SensitiveType, fieldId: string) => void;
  debounceMs?: number;
}

const DEFAULT_DEBOUNCE_MS = 150;

/**
 * Determines if an element is a sensitive field, and maps it to a SensitiveType.
 */
export function detectFieldType(
  el: Element,
  customSelectors?: string[],
): SensitiveType | null {
  if (
    !(el instanceof HTMLInputElement) &&
    !(el instanceof HTMLTextAreaElement) &&
    !(el instanceof HTMLSelectElement)
  ) {
    return null;
  }

  // 1. Site-registered selectors
  if (customSelectors && customSelectors.length > 0) {
    for (const selector of customSelectors) {
      try {
        if (el.matches(selector)) {
          const textHint = `${el.name || ''} ${el.id || ''} ${el.className || ''}`.toLowerCase();
          if (textHint.includes('pass')) return 'PASSWORD';
          if (textHint.includes('email')) return 'EMAIL';
          if (textHint.includes('phone') || textHint.includes('mobile')) return 'PHONE_IN';
          return 'HEALTH';
        }
      } catch {
        // Invalid selector, skip
      }
    }
  }

  // 2. HTML input type
  const typeAttr = (el.getAttribute('type') || (el as HTMLInputElement).type || '').toLowerCase();
  if (typeAttr === 'password') return 'PASSWORD';
  if (typeAttr === 'email') return 'EMAIL';
  if (typeAttr === 'tel') return 'PHONE_IN';

  // 3. Autocomplete attribute tokens
  const autocomplete = (el.getAttribute('autocomplete') || '').toLowerCase();
  if (autocomplete) {
    if (autocomplete.includes('email')) return 'EMAIL';
    if (autocomplete.includes('tel')) return 'PHONE_IN';
    if (
      autocomplete.includes('name') ||
      autocomplete.includes('given-name') ||
      autocomplete.includes('family-name')
    ) {
      return 'NAME';
    }
    if (autocomplete.includes('bday')) return 'DOB';
    if (autocomplete.includes('street-address') || autocomplete.includes('postal-code')) {
      return 'ADDRESS';
    }
    if (autocomplete.includes('cc-number')) return 'CARD';
  }

  // 4. Pattern matching on name, id, and placeholder
  const placeholder = el.getAttribute('placeholder') || '';
  const identifier = `${el.name || ''} ${el.id || ''} ${placeholder}`.toLowerCase();

  if (/\b(emails?)\b/.test(identifier)) return 'EMAIL';
  if (/\b(phone|mobile|telephone)\b/.test(identifier)) return 'PHONE_IN';
  if (/\baadhaar\b/.test(identifier)) return 'AADHAAR';
  if (/\bpan\b|pancard/.test(identifier)) return 'PAN';
  if (/\b(dob|birth|bday)\b/.test(identifier)) return 'DOB';
  if (/\b(symptoms?|diagnos[ei]s|medical|health|condition|treatment)\b/.test(identifier)) {
    return 'HEALTH';
  }

  return null;
}

/**
 * Starts observing sensitive DOM inputs with debouncing, capture-phase dispatch, and MutationObserver.
 */
export function observeSensitiveInputs(options: ObserveOptions): () => void {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return () => {};
  }

  const debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS;
  const timers = new Map<Element, any>();

  const getFieldId = (el: Element): string => {
    return el.id || el.getAttribute('name') || `sg-field-${Math.random().toString(36).slice(2, 8)}`;
  };

  const handleInputEvent = (el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement) => {
    const sensitiveType = detectFieldType(el, options.sensitiveFieldSelectors);
    if (!sensitiveType) return;

    if (timers.has(el)) {
      clearTimeout(timers.get(el));
    }

    const timer = setTimeout(() => {
      timers.delete(el);
      const val = el.value;
      if (val && val.length >= 4) {
        options.onCapture(val, sensitiveType, getFieldId(el));
      }
    }, debounceMs);

    timers.set(el, timer);
  };

  const onCaptureEvent = (event: Event) => {
    const target = event.target;
    if (target instanceof Element) {
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement
      ) {
        handleInputEvent(target);
      }
    }
  };

  document.addEventListener('input', onCaptureEvent, true);
  document.addEventListener('change', onCaptureEvent, true);
  document.addEventListener('blur', onCaptureEvent, true);

  // MutationObserver to track field insertions
  let mutationObserver: MutationObserver | null = null;
  if (typeof MutationObserver !== 'undefined' && document.body) {
    mutationObserver = new MutationObserver(() => {
      // DOM updated
    });
    mutationObserver.observe(document.body, {
      childList: true,
      subtree: true,
    });
  }

  // Cleanup function
  return () => {
    if (mutationObserver) {
      mutationObserver.disconnect();
      mutationObserver = null;
    }
    document.removeEventListener('input', onCaptureEvent, true);
    document.removeEventListener('change', onCaptureEvent, true);
    document.removeEventListener('blur', onCaptureEvent, true);

    for (const timer of timers.values()) {
      clearTimeout(timer);
    }
    timers.clear();
  };
}
