import * as fs from 'fs';
import * as path from 'path';
import { parseOutgoingPayload } from '../packages/shadowgate/src/payload/parse.js';
import { runDetectorPipeline } from '../packages/shadowgate/src/detect/pipeline.js';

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
  totalCases: number;
  positiveCount: number;
  negativeCount: number;
  cases: FixtureCase[];
}

function runMetricsEvaluation() {
  const fixturePath = path.resolve(process.cwd(), 'fixtures/detector.v1.json');
  if (!fs.existsSync(fixturePath)) {
    console.error(`Fixture file not found at ${fixturePath}`);
    process.exit(1);
  }

  const fixture: FixtureFile = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));

  let tp = 0; // True Positives: positive case where expectedType is detected
  let fn = 0; // False Negatives: positive case where expectedType is missed
  let tn = 0; // True Negatives: negative case where 0 enforced findings occur
  let fp = 0; // False Positives: negative case where >= 1 enforced findings occur

  const falsePositiveCases: Array<{ id: string; description: string; findings: any[] }> = [];
  const falseNegativeCases: Array<{ id: string; expected: string; description: string }> = [];

  for (const testCase of fixture.cases) {
    const parsed = parseOutgoingPayload(testCase.payload, 'https://collector.example.com');
    const result = runDetectorPipeline(parsed.segments, {
      minConfidence: 0.7,
      lowConfidenceAction: 'log_only',
    });

    if (testCase.label === 'positive') {
      const match = result.enforcedFindings.some((f) => f.type === testCase.expectedType);
      if (match) {
        tp++;
      } else {
        fn++;
        falseNegativeCases.push({
          id: testCase.id,
          expected: testCase.expectedType ?? 'unknown',
          description: testCase.description,
        });
      }
    } else {
      if (result.enforcedFindings.length === 0) {
        tn++;
      } else {
        fp++;
        falsePositiveCases.push({
          id: testCase.id,
          description: testCase.description,
          findings: result.enforcedFindings,
        });
      }
    }
  }

  const precision = tp + fp > 0 ? tp / (tp + fp) : 1;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 1;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const fpr = fp + tn > 0 ? fp / (fp + tn) : 0;

  const runTimestamp = new Date().toISOString();

  const reportData = {
    fixtureVersion: fixture.version,
    runTimestamp,
    totalCases: fixture.totalCases,
    confusionMatrix: {
      tp: { count: tp, formula: `${tp} / ${tp + fn} positive targets detected` },
      fn: { count: fn, formula: `${fn} / ${tp + fn} positive targets missed` },
      tn: { count: tn, formula: `${tn} / ${tn + fp} negative cases cleared` },
      fp: { count: fp, formula: `${fp} / ${tn + fp} false alarms` },
    },
    metrics: {
      precision: {
        value: precision,
        percentage: `${(precision * 100).toFixed(2)}%`,
        numerator: tp,
        denominator: tp + fp,
        formula: 'TP / (TP + FP)',
      },
      recall: {
        value: recall,
        percentage: `${(recall * 100).toFixed(2)}%`,
        numerator: tp,
        denominator: tp + fn,
        formula: 'TP / (TP + FN)',
      },
      f1Score: {
        value: f1,
        percentage: `${(f1 * 100).toFixed(2)}%`,
        formula: '2 * (Precision * Recall) / (Precision + Recall)',
      },
      falsePositiveRate: {
        value: fpr,
        percentage: `${(fpr * 100).toFixed(2)}%`,
        numerator: fp,
        denominator: fp + tn,
        formula: 'FP / (FP + TN)',
      },
    },
    falsePositiveCases,
    falseNegativeCases,
  };

  const reportDir = path.resolve(process.cwd(), 'reports');
  fs.mkdirSync(reportDir, { recursive: true });

  // Save JSON report
  const jsonReportPath = path.join(reportDir, 'detector-metrics.json');
  fs.writeFileSync(jsonReportPath, JSON.stringify(reportData, null, 2), 'utf8');

  // Save Markdown report
  const mdReportPath = path.join(reportDir, 'detector-metrics.md');
  const mdContent = `# ShadowGate Detector Evaluation Report

- **Run Timestamp**: ${runTimestamp}
- **Fixture Version**: \`${fixture.version}\`
- **Total Test Cases**: ${fixture.totalCases} (${fixture.positiveCount} positive, ${fixture.negativeCount} negative)
- **Dataset Property**: 100% Synthetic, Fixed Random Seeds, Zero Real Personal Data

---

## 1. Summary Metrics

| Metric | Formula | Fraction | Percentage |
| :--- | :--- | :--- | :--- |
| **Precision** | \`TP / (TP + FP)\` | \`${tp} / ${tp + fp}\` | **${(precision * 100).toFixed(2)}%** |
| **Recall** | \`TP / (TP + FN)\` | \`${tp} / ${tp + fn}\` | **${(recall * 100).toFixed(2)}%** |
| **F1 Score** | \`2 * (P * R) / (P + R)\` | Harmonic mean | **${(f1 * 100).toFixed(2)}%** |
| **False-Positive Rate (FPR)** | \`FP / (FP + TN)\` | \`${fp} / ${fp + tn}\` | **${(fpr * 100).toFixed(2)}%** |

---

## 2. Confusion Matrix

| | Actual Positive | Actual Negative |
| :--- | :--- | :--- |
| **Enforced Finding** | **TP: ${tp}** | **FP: ${fp}** |
| **No Enforced Finding** | **FN: ${fn}** | **TN: ${tn}** |

---

## 3. False Positive Cases
${
  falsePositiveCases.length === 0
    ? '*None. Zero false positive detections observed across all negative test cases.*'
    : falsePositiveCases
        .map(
          (c) =>
            `- **${c.id}**: ${c.description} (triggered findings: ${JSON.stringify(c.findings)})`,
        )
        .join('\n')
}

## 4. False Negative Cases
${
  falseNegativeCases.length === 0
    ? '*None. All expected positive identifiers detected successfully.*'
    : falseNegativeCases
        .map((c) => `- **${c.id}**: Expected ${c.expected} (${c.description})`)
        .join('\n')
}
`;

  fs.writeFileSync(mdReportPath, mdContent, 'utf8');

  console.log('======================================================');
  console.log(`ShadowGate Detector Metrics Evaluation (${fixture.version})`);
  console.log('======================================================');
  console.log(`Timestamp : ${runTimestamp}`);
  console.log(`Cases     : ${fixture.totalCases} (Pos: ${fixture.positiveCount}, Neg: ${fixture.negativeCount})`);
  console.log(`Precision : ${(precision * 100).toFixed(2)}% (${tp}/${tp + fp})`);
  console.log(`Recall    : ${(recall * 100).toFixed(2)}% (${tp}/${tp + fn})`);
  console.log(`F1 Score  : ${(f1 * 100).toFixed(2)}%`);
  console.log(`FPR       : ${(fpr * 100).toFixed(2)}% (${fp}/${fp + tn})`);
  console.log(`False Positives : ${falsePositiveCases.length}`);
  console.log(`Reports generated at:`);
  console.log(`- ${jsonReportPath}`);
  console.log(`- ${mdReportPath}`);
  console.log('======================================================');
}

runMetricsEvaluation();
