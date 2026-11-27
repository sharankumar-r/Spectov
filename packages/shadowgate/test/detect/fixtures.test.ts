import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { runDetectorPipeline } from '../../src/detect/pipeline.js';
import { parseOutgoingPayload } from '../../src/payload/parse.js';

interface FixtureCase {
  id: string;
  label: 'positive' | 'negative';
  synthetic: true;
  seed: number;
  payload: string;
  payloadType: 'json' | 'url-encoded' | 'form-data' | 'text';
  expectedType: string | null;
  description: string;
}

interface FixtureFile {
  version: string;
  cases: FixtureCase[];
}

const fixturePath = path.resolve(__dirname, '../../../../fixtures/detector.v1.json');
const fixtureContent = fs.readFileSync(fixturePath, 'utf8');
const fixtureData: FixtureFile = JSON.parse(fixtureContent);

describe('Table-Driven Labelled Synthetic Fixtures (fixtures/detector.v1.json)', () => {
  it('loads versioned synthetic fixture with at least 100 positive and 100 negative cases', () => {
    expect(fixtureData.version).toBe('detector.v1');
    const positives = fixtureData.cases.filter((c) => c.label === 'positive');
    const negatives = fixtureData.cases.filter((c) => c.label === 'negative');
    expect(positives.length).toBeGreaterThanOrEqual(100);
    expect(negatives.length).toBeGreaterThanOrEqual(100);
    expect(fixtureData.cases.every((c) => c.synthetic === true && typeof c.seed === 'number')).toBe(true);
  });

  const positives = fixtureData.cases.filter((c) => c.label === 'positive');
  describe.each(positives)('Positive Case: $id - $description', (testCase) => {
    it(`detects expected sensitive type ${testCase.expectedType}`, () => {
      const parsed = parseOutgoingPayload(testCase.payload, 'https://collector.example.com');
      const result = runDetectorPipeline(parsed.segments, {
        minConfidence: 0.7,
        lowConfidenceAction: 'log_only',
      });

      const hasExpected = result.enforcedFindings.some((f) => f.type === testCase.expectedType);
      expect(hasExpected, `Expected ${testCase.expectedType} to be detected in ${testCase.id}`).toBe(true);
    });
  });

  const negatives = fixtureData.cases.filter((c) => c.label === 'negative');
  describe.each(negatives)('Negative Case: $id - $description', (testCase) => {
    it('produces no enforced findings', () => {
      const parsed = parseOutgoingPayload(testCase.payload, 'https://collector.example.com');
      const result = runDetectorPipeline(parsed.segments, {
        minConfidence: 0.7,
        lowConfidenceAction: 'log_only',
      });

      expect(result.enforcedFindings.length, `Expected 0 enforced findings for negative case ${testCase.id}`).toBe(0);
    });
  });
});
