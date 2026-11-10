/**
 * User-Facing Privacy Receipt Generator
 */
import type { Action, EgressEvent, ReceiptSummary, SensitiveType } from '../schema.js';

export function generateReceipt(
  events: EgressEvent[],
  origin: string = typeof window !== 'undefined' ? (window.location?.origin ?? '') : '',
): ReceiptSummary {
  const actionCounts: Record<Action, number> = {
    allow: 0,
    redact: 0,
    generalise: 0,
    drop: 0,
    block: 0,
    log_only: 0,
  };

  const inspectability = {
    yes: 0,
    partial: 0,
    no: 0,
  };

  const typesProtectedSet = new Set<SensitiveType>();

  for (const ev of events) {
    actionCounts[ev.action] = (actionCounts[ev.action] || 0) + 1;
    inspectability[ev.inspectable] = (inspectability[ev.inspectable] || 0) + 1;
    for (const f of ev.findings) {
      typesProtectedSet.add(f.type);
    }
  }

  return {
    generatedAt: Date.now(),
    origin,
    totalEvents: events.length,
    actionCounts,
    typesProtected: Array.from(typesProtectedSet),
    inspectability,
  };
}
