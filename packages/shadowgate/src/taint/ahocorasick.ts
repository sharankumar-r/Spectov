/**
 * Aho-Corasick Multi-Pattern Automaton Stub
 */
export class AhoCorasickAutomaton {
  private patterns: Set<string> = new Set();

  public addPattern(pattern: string): void {
    if (pattern) this.patterns.add(pattern);
  }

  public search(text: string): Array<{ pattern: string; index: number }> {
    const matches: Array<{ pattern: string; index: number }> = [];
    for (const pat of this.patterns) {
      const idx = text.indexOf(pat);
      if (idx !== -1) {
        matches.push({ pattern: pat, index: idx });
      }
    }
    return matches;
  }

  public clear(): void {
    this.patterns.clear();
  }
}
