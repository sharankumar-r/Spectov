import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { observeSensitiveInputs } from '../../src/taint/capture.js';
import type { SensitiveType } from '../../src/schema.js';

describe('DOM Sensitive Field Capture & MutationObserver (Phase 3)', () => {
  let captures: Array<{ value: string; type: SensitiveType; fieldId: string }> = [];
  let cleanupObserver: (() => void) | null = null;

  beforeEach(() => {
    captures = [];
    document.body.innerHTML = '';
  });

  afterEach(() => {
    if (cleanupObserver) {
      cleanupObserver();
      cleanupObserver = null;
    }
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('observes sensitive input fields matching type, autocomplete and name patterns (debounced 150ms)', async () => {
    cleanupObserver = observeSensitiveInputs({
      onCapture: (value, type, fieldId) => {
        captures.push({ value, type, fieldId });
      },
      debounceMs: 50,
    });

    // 1. type="email"
    const emailInput = document.createElement('input');
    emailInput.type = 'email';
    emailInput.id = 'user-email';
    document.body.appendChild(emailInput);

    // 2. type="password"
    const pwdInput = document.createElement('input');
    pwdInput.type = 'password';
    pwdInput.id = 'user-pwd';
    document.body.appendChild(pwdInput);

    // 3. autocomplete="cc-number"
    const cardInput = document.createElement('input');
    cardInput.type = 'text';
    cardInput.autocomplete = 'cc-number';
    cardInput.id = 'user-card';
    document.body.appendChild(cardInput);

    // Simulate input typing
    emailInput.value = 'patient@clinic.com';
    emailInput.dispatchEvent(new Event('input', { bubbles: true }));

    pwdInput.value = 'SecretP@ssword99!';
    pwdInput.dispatchEvent(new Event('change', { bubbles: true }));

    cardInput.value = '4532015012345678';
    cardInput.dispatchEvent(new Event('blur', { bubbles: true }));

    // Wait for debounce
    await new Promise((r) => setTimeout(r, 80));

    expect(captures).toHaveLength(3);
    expect(captures.find((c) => c.fieldId === 'user-email')?.type).toBe('EMAIL');
    expect(captures.find((c) => c.fieldId === 'user-pwd')?.type).toBe('PASSWORD');
    expect(captures.find((c) => c.fieldId === 'user-card')?.type).toBe('CARD');
  });

  it('never observes unregistered, unmatched regular text inputs', async () => {
    cleanupObserver = observeSensitiveInputs({
      onCapture: (value, type, fieldId) => {
        captures.push({ value, type, fieldId });
      },
      debounceMs: 50,
    });

    const regularInput = document.createElement('input');
    regularInput.type = 'text';
    regularInput.name = 'search_query';
    regularInput.id = 'search-box';
    document.body.appendChild(regularInput);

    regularInput.value = 'common public query terms';
    regularInput.dispatchEvent(new Event('input', { bubbles: true }));

    await new Promise((r) => setTimeout(r, 80));
    expect(captures).toHaveLength(0);
  });

  it('never taints values shorter than 4 characters', async () => {
    cleanupObserver = observeSensitiveInputs({
      onCapture: (value, type, fieldId) => {
        captures.push({ value, type, fieldId });
      },
      debounceMs: 50,
    });

    const emailInput = document.createElement('input');
    emailInput.type = 'email';
    document.body.appendChild(emailInput);

    emailInput.value = 'a@b'; // only 3 chars
    emailInput.dispatchEvent(new Event('input', { bubbles: true }));

    await new Promise((r) => setTimeout(r, 80));
    expect(captures).toHaveLength(0);
  });

  it('observes dynamically added fields via MutationObserver', async () => {
    cleanupObserver = observeSensitiveInputs({
      onCapture: (value, type, fieldId) => {
        captures.push({ value, type, fieldId });
      },
      debounceMs: 50,
    });

    // Dynamically insert input after observer initialization
    const dynamicInput = document.createElement('input');
    dynamicInput.name = 'patient_phone';
    dynamicInput.placeholder = 'Enter mobile number';
    dynamicInput.id = 'dyn-phone';
    document.body.appendChild(dynamicInput);

    // Wait a tick for MutationObserver to register
    await new Promise((r) => setTimeout(r, 20));

    dynamicInput.value = '+919876543210';
    dynamicInput.dispatchEvent(new Event('input', { bubbles: true }));

    await new Promise((r) => setTimeout(r, 80));
    expect(captures).toHaveLength(1);
    expect(captures[0].type).toBe('PHONE_IN');
    expect(captures[0].value).toBe('+919876543210');
  });

  it('observes custom registered selectors via sensitiveFieldSelectors', async () => {
    cleanupObserver = observeSensitiveInputs({
      sensitiveFieldSelectors: ['.custom-symptom-input'],
      onCapture: (value, type, fieldId) => {
        captures.push({ value, type, fieldId });
      },
      debounceMs: 50,
    });

    const customInput = document.createElement('textarea');
    customInput.className = 'custom-symptom-input';
    customInput.id = 'custom-sym';
    document.body.appendChild(customInput);

    customInput.value = 'Severe persistent fever';
    customInput.dispatchEvent(new Event('input', { bubbles: true }));

    await new Promise((r) => setTimeout(r, 80));
    expect(captures).toHaveLength(1);
    expect(captures[0].value).toBe('Severe persistent fever');
  });
});
