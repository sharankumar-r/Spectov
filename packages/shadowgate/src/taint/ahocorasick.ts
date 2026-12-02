/**
 * Aho-Corasick Multi-Pattern String Matching Automaton
 * Provides single-pass linear time multi-string search over outgoing payloads.
 */
import type { SensitiveType } from '../schema.js';

export interface PatternMeta {
  id: string;
  encoding: string;
  type: SensitiveType;
  caseInsensitive?: boolean;
}

export interface StoredPattern extends PatternMeta {
  pattern: string;
}

export interface MatchResult {
  pattern: string;
  index: number;
  end: number;
  id: string;
  encoding: string;
  type: SensitiveType;
}

class TrieNode {
  public children = new Map<string, TrieNode>();
  public failure: TrieNode | null = null;
  public outputs: StoredPattern[] = [];
  public failureOutputs: StoredPattern[] = [];
}

export class AhoCorasickAutomaton {
  private root = new TrieNode();
  private patternCount = 0;
  private isBuilt = false;

  public addPattern(pattern: string, meta: PatternMeta): void {
    if (!pattern || pattern.length === 0) return;
    this.isBuilt = false;

    this.insert(pattern, { ...meta, pattern });

    if (meta.caseInsensitive) {
      const lower = pattern.toLowerCase();
      const upper = pattern.toUpperCase();
      if (lower !== pattern) {
        this.insert(lower, { ...meta, pattern: lower });
      }
      if (upper !== pattern) {
        this.insert(upper, { ...meta, pattern: upper });
      }
    }
  }

  private insert(pattern: string, stored: StoredPattern): void {
    let current = this.root;
    for (let i = 0; i < pattern.length; i++) {
      const char = pattern[i]!;
      let next = current.children.get(char);
      if (!next) {
        next = new TrieNode();
        current.children.set(char, next);
      }
      current = next;
    }
    current.outputs.push(stored);
    this.patternCount++;
  }

  /**
   * Builds failure links using breadth-first search.
   */
  public build(): void {
    const queue: TrieNode[] = [];

    // Root children failure links point to root
    for (const child of this.root.children.values()) {
      child.failure = this.root;
      child.failureOutputs = [];
      queue.push(child);
    }

    while (queue.length > 0) {
      const current = queue.shift()!;

      for (const [char, nextNode] of current.children.entries()) {
        let fallback = current.failure;
        while (fallback !== null && !fallback.children.has(char)) {
          fallback = fallback.failure;
        }

        nextNode.failure = fallback ? fallback.children.get(char)! : this.root;
        nextNode.failureOutputs = [
          ...nextNode.failure.outputs,
          ...nextNode.failure.failureOutputs,
        ];

        queue.push(nextNode);
      }
    }

    this.isBuilt = true;
  }

  /**
   * Searches the text in a single pass O(N) returning all match offsets and metadata.
   */
  public search(text: string): MatchResult[] {
    if (!this.isBuilt) {
      this.build();
    }

    const matches: MatchResult[] = [];
    let current: TrieNode | null = this.root;

    for (let i = 0; i < text.length; i++) {
      const char = text[i]!;

      while (current !== null && !current.children.has(char)) {
        current = current.failure;
      }

      if (current === null) {
        current = this.root;
      } else {
        current = current.children.get(char)!;
        const combinedOutputs =
          current.failureOutputs.length > 0
            ? [...current.outputs, ...current.failureOutputs]
            : current.outputs;
        for (const out of combinedOutputs) {
          matches.push({
            pattern: out.pattern,
            index: i - out.pattern.length + 1,
            end: i + 1,
            id: out.id,
            encoding: out.encoding,
            type: out.type,
          });
        }
      }
    }

    return matches;
  }

  public size(): number {
    return this.patternCount;
  }

  public clear(): void {
    this.root = new TrieNode();
    this.patternCount = 0;
    this.isBuilt = false;
  }
}
