import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { AhoCorasickAutomaton } from '../../src/taint/ahocorasick.js';

describe('Aho-Corasick Multi-Pattern Automaton Property Test', () => {
  it('returns exactly the same matches as a naive substring search for arbitrary patterns and text', () => {
    // Generate an array of 1 to 5 random patterns (min 3 chars each) and random text
    const patternArbitrary = fc.string({ minLength: 3, maxLength: 8 });
    const patternsListArbitrary = fc.uniqueArray(patternArbitrary, { minLength: 1, maxLength: 5 });
    const textArbitrary = fc.string({ minLength: 10, maxLength: 100 });

    fc.assert(
      fc.property(patternsListArbitrary, textArbitrary, (patterns, text) => {
        const automaton = new AhoCorasickAutomaton();
        for (const pat of patterns) {
          automaton.addPattern(pat, { id: pat, encoding: 'plain', type: 'EMAIL' });
        }
        automaton.build();

        const acMatches = automaton.search(text);

        // Naive baseline: find all occurrences of each pattern using indexOf
        const naiveMatches: Array<{ pattern: string; index: number }> = [];
        for (const pat of patterns) {
          let pos = 0;
          while ((pos = text.indexOf(pat, pos)) !== -1) {
            naiveMatches.push({ pattern: pat, index: pos });
            pos += 1;
          }
        }

        // Sort both by index, then pattern
        const sortFn = (a: { pattern: string; index: number }, b: { pattern: string; index: number }) =>
          a.index !== b.index ? a.index - b.index : a.pattern.localeCompare(b.pattern);

        const sortedAc = acMatches
          .map((m) => ({ pattern: m.pattern, index: m.index }))
          .sort(sortFn);
        const sortedNaive = naiveMatches.sort(sortFn);

        expect(sortedAc).toEqual(sortedNaive);
      }),
      { numRuns: 100 },
    );
  });

  it('supports case-insensitive hex matching for hash patterns', () => {
    const hexPattern = '6e3913852f512d76acff15d1e402c7502a5bbe6101745a7120a2a4833ebd2350';
    const automaton = new AhoCorasickAutomaton();
    automaton.addPattern(hexPattern, {
      id: 'test-hash',
      encoding: 'sha256',
      type: 'EMAIL',
      caseInsensitive: true,
    });
    automaton.build();

    // Uppercase text in payload
    const textUppercase = `destination_hash=${hexPattern.toUpperCase()}&source=pixel`;
    const matches = automaton.search(textUppercase);

    expect(matches).toHaveLength(1);
    expect(matches[0].index).toBe(textUppercase.indexOf(hexPattern.toUpperCase()));
  });
});
