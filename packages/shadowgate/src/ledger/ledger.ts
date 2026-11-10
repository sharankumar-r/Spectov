/**
 * In-Memory Audit Ledger
 * Stores sanitized EgressEvent records with zero secret retention.
 */
import type { EgressEvent } from '../schema.js';

export class AuditLedger {
  private events: EgressEvent[] = [];
  private maxEvents: number;

  constructor(maxEvents = 1000) {
    this.maxEvents = maxEvents;
  }

  public record(event: EgressEvent): void {
    if (this.events.length >= this.maxEvents) {
      this.events.shift();
    }
    this.events.push(event);
  }

  public getEvents(): EgressEvent[] {
    return [...this.events];
  }

  public clear(): void {
    this.events = [];
  }
}
