/**
 * Ephemeral In-Memory Taint Store
 */
import type { SensitiveType } from '../schema.js';
import { AhoCorasickAutomaton } from './ahocorasick.js';

export interface TaintEntry {
  type: SensitiveType;
  addedAt: number;
}

export class TaintStore {
  private automaton = new AhoCorasickAutomaton();
  private entries = new Map<string, TaintEntry>();

  public taint(value: string, type: SensitiveType): void {
    if (!value || value.length < 2) return;
    this.automaton.addPattern(value);
    this.entries.set(value, { type, addedAt: Date.now() });
  }

  public scan(payload: string) {
    return this.automaton.search(payload);
  }

  public clear(): void {
    this.automaton.clear();
    this.entries.clear();
  }
}
