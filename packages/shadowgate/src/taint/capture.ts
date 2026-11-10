/**
 * DOM Input Capture and Field Observer
 */
import type { SensitiveType } from '../schema.js';

export function observeFields(
  _selectors?: string[],
  _onCapture?: (value: string, type: SensitiveType) => void,
): () => void {
  // Phase 1 skeleton
  return () => {};
}
