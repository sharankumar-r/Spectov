/**
 * User-Facing Privacy Receipt Generator
 * Builds human-readable per-destination summaries without ever retaining or displaying raw values.
 */
import type {
  Action,
  DestinationReceipt,
  EgressEvent,
  ReceiptSummary,
  SensitiveType,
} from '../schema.js';

const FRIENDLY_TYPE_NAMES: Record<SensitiveType, string> = {
  EMAIL: 'email',
  PHONE_IN: 'mobile number',
  AADHAAR: 'Aadhaar',
  PAN: 'PAN',
  GSTIN: 'GSTIN',
  IFSC: 'IFSC',
  UPI: 'UPI ID',
  CARD: 'payment card',
  DOB: 'date of birth',
  NAME: 'name',
  ADDRESS: 'address',
  HEALTH: 'symptoms',
  PASSWORD: 'password',
};

function labelDestination(dest: string, origin: string): string {
  const lower = dest.toLowerCase();
  if (lower.includes('/analytics')) return 'Analytics';
  if (lower.includes('/tr')) return 'Ad Pixel';
  if (lower.includes('/replay')) return 'Session Replay';
  if (lower.includes('/sentry')) return 'Error Tracker';
  if (origin && dest.startsWith(origin)) return 'CareNow API (First-Party)';
  return dest;
}

function joinNaturalList(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0]!;
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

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
  const byDestination = new Map<string, EgressEvent[]>();

  for (const ev of events) {
    actionCounts[ev.action] = (actionCounts[ev.action] || 0) + 1;
    inspectability[ev.inspectable] = (inspectability[ev.inspectable] || 0) + 1;
    for (const f of ev.findings) {
      typesProtectedSet.add(f.type);
    }

    const list = byDestination.get(ev.destination) ?? [];
    list.push(ev);
    byDestination.set(ev.destination, list);
  }

  const perDestination: DestinationReceipt[] = [];
  for (const [destination, destEvents] of byDestination.entries()) {
    const label = labelDestination(destination, origin);
    const hasCleanAllows = destEvents.some((e) => e.action === 'allow' && e.findings.length === 0);
    const blockedCount = destEvents.filter((e) => e.action === 'block').length;
    const redactedOrDroppedTypes = new Set<string>();
    const generalisedTypes = new Set<string>();
    const observedInMonitor = new Set<string>();

    for (const ev of destEvents) {
      for (const f of ev.findings) {
        const friendly = FRIENDLY_TYPE_NAMES[f.type] ?? f.type.toLowerCase();
        if (ev.action === 'redact' || ev.action === 'drop' || ev.action === 'block') {
          redactedOrDroppedTypes.add(friendly);
        } else if (ev.action === 'generalise') {
          generalisedTypes.add(friendly);
        } else if (ev.action === 'log_only') {
          observedInMonitor.add(friendly);
        }
      }
    }

    const parts: string[] = [];
    if (blockedCount === destEvents.length) {
      const protectedList = joinNaturalList(Array.from(redactedOrDroppedTypes));
      parts.push(
        protectedList
          ? `${label} requests were blocked before sending (${protectedList} never left your device).`
          : `${label} requests were blocked before sending.`,
      );
    } else {
      if (hasCleanAllows && label === 'Analytics') {
        parts.push('Analytics received: page views.');
      } else if (hasCleanAllows) {
        parts.push(`${label} received: non-sensitive operational data.`);
      }

      if (redactedOrDroppedTypes.size > 0) {
        const listStr = joinNaturalList(Array.from(redactedOrDroppedTypes));
        parts.push(`Your ${listStr} were removed before sending.`);
      }
      if (generalisedTypes.size > 0) {
        const listStr = joinNaturalList(Array.from(generalisedTypes));
        parts.push(`Your ${listStr} were generalised before sending.`);
      }
      if (observedInMonitor.size > 0) {
        const listStr = joinNaturalList(Array.from(observedInMonitor));
        parts.push(`Monitor mode observed ${listStr} in outbound telemetry.`);
      }
      if (parts.length === 0) {
        parts.push(`${label} received ${destEvents.length} authorised request(s).`);
      }
    }

    perDestination.push({
      destination,
      label,
      totalRequests: destEvents.length,
      summary: parts.join(' '),
    });
  }

  return {
    generatedAt: Date.now(),
    origin,
    totalEvents: events.length,
    actionCounts,
    typesProtected: Array.from(typesProtectedSet),
    inspectability,
    perDestination,
  };
}
