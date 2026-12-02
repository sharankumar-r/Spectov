import { Badge, Card, CodeBlock, PageHead } from '../components/ui.js';

const SNIPPETS = {
  build: `# The SDK lives in this monorepo as @shadowgate/sdk (not published to npm)
pnpm install
pnpm --filter @shadowgate/sdk build
# -> packages/shadowgate/dist/index.js           (ESM + .d.ts)
# -> packages/shadowgate/dist/shadowgate.iife.js (single <script>, ~35 KB gzipped)`,
  script: `<!-- Load first, before any third-party tag -->
<script src="/shadowgate.iife.js"></script>
<script>
  ShadowGate.init({
    mode: 'enforce',
    firstPartyOrigins: [location.origin],
    policies: [{ match: '*', defaultAction: 'redact' }],
    onError: 'fail-closed',
  });
</script>`,
  esm: `import { ShadowGate, type ShadowGateConfig } from '@shadowgate/sdk';

const config: ShadowGateConfig = {
  mode: 'enforce',                  // or 'monitor' to observe without modifying
  firstPartyOrigins: [window.location.origin],
  policies: [/* see below */],
  transforms: { hashes: true },     // catch SHA-256 / SHA-1 "advanced matching"
  minConfidence: 0.7,
  lowConfidenceAction: 'log_only',
  onError: 'fail-closed',
  panel: true,                      // in-page egress panel
};

ShadowGate.init(config);            // throws if the config fails schema validation`,
  policies: `policies: [
  // Evaluated in order: the first matching rule wins
  { match: 'https://analytics.example.com/*', defaultAction: 'redact' },
  {
    match: 'https://*.ads.example.net/*',
    defaultAction: 'block',
    perType: { EMAIL: 'drop', DOB: 'generalise' },
  },
  { match: 'https://errors.example.io/*', defaultAction: 'redact', onUninspectable: 'block' },
  // Required catch-all
  { match: '*', defaultAction: 'block', onUninspectable: 'block', onError: 'fail-closed' },
]`,
  fields: `// Sensitive inputs are found by type, autocomplete and name automatically.
// Register anything else explicitly:
ShadowGate.registerField('#medical-record-number');

// Or taint a value you already hold (e.g. from your own API):
await ShadowGate.taint(patient.email, 'EMAIL');`,
  subscribe: `// Metadata-only audit events, as they are recorded
const unsubscribe = ShadowGate.subscribe((event) => {
  // event: { id, ts, channel, destination, findings[{ type, via, encoding, location, confidence }],
  //          action, reason, bytesBefore, bytesAfter, overheadMs, inspectable }
  console.log(event.action, event.destination, event.findings.map((f) => f.type));
});

ShadowGate.ledger();        // everything recorded so far
ShadowGate.taintSummary();  // observed fields + variant encodings (never values)`,
  receipt: `import { ShadowGate } from '@shadowgate/sdk';

const receipt = ShadowGate.receipt();
// receipt.perDestination -> [{ label: 'Analytics', summary: 'Analytics received: page views. Your email and symptoms were removed before sending.' }]
// receipt.actionCounts, receipt.typesProtected, receipt.inspectability`,
  rrweb: `import { record } from 'rrweb';
import { createRrwebOptions, wrapRrwebRecord } from '@shadowgate/sdk';

record({ emit: send, ...createRrwebOptions() });   // mask sensitive inputs & text in replays
// or: const safeRecord = wrapRrwebRecord(record);`,
  control: `ShadowGate.getStatus();   // { initialized, enabled, mode, policyState, policyCount, ... }
ShadowGate.disable();     // emergency pass-through (wrappers stay, nothing is modified)
ShadowGate.enable();
ShadowGate.destroy();     // restore every native API and clear in-memory state`,
};

const API: Array<[string, string]> = [
  ['ShadowGate.init(config)', 'Validate config, wrap fetch / XHR / sendBeacon / Image / WebSocket / form, start observing sensitive inputs'],
  ['ShadowGate.subscribe(fn)', 'Receive each metadata-only EgressEvent; returns unsubscribe'],
  ['ShadowGate.ledger()', 'All recorded EgressEvents'],
  ['ShadowGate.receipt()', 'Plain-language privacy receipt (ReceiptSummary)'],
  ['ShadowGate.taintSummary()', 'Observed fields, categories and variant encodings, with no values'],
  ['ShadowGate.taint(value, type)', 'Track a value you already hold'],
  ['ShadowGate.registerField(selector)', 'Treat an extra input as sensitive'],
  ['ShadowGate.getStatus() / enable() / disable() / destroy()', 'Lifecycle and emergency controls'],
  ['PolicyEngine, matchUrlPattern', 'Evaluate policies outside the runtime (tests, previews)'],
  ['runDetectorPipeline, recognise*', 'Deterministic detectors: Aadhaar (Verhoeff), card (Luhn), GSTIN (mod-36), PAN, IFSC, UPI, email, phone, DOB'],
  ['generateReceipt(events, origin)', 'Build a receipt from any list of events'],
  ['createRrwebOptions, wrapRrwebRecord', 'Session-replay masking adapter'],
  ['validateConfig, ShadowGateConfigSchema', 'Zod schema for configuration'],
];

export function SdkIntegration() {
  return (
    <>
      <PageHead
        title="SDK Integration"
        sub="Add ShadowGate to a site. Every snippet uses the package's real exports; nothing here is aspirational."
        actions={<Badge tone="primary" icon="code">@shadowgate/sdk 0.1.0</Badge>}
      />
      <div className="grid cols-2">
        <div className="stack">
          <Card title="1 · Build the SDK">
            <CodeBlock code={SNIPPETS.build} label="shell" />
          </Card>
          <Card title="2 · Add it to a page" sub="Load before any third-party script so the native APIs are wrapped first">
            <CodeBlock code={SNIPPETS.script} label="html" />
          </Card>
          <Card title="3 · Configure (ES modules)">
            <CodeBlock code={SNIPPETS.esm} label="ts" />
          </Card>
          <Card title="4 · Write policies" sub="Actions: allow, redact, generalise, drop, block, log_only">
            <CodeBlock code={SNIPPETS.policies} label="ts" />
          </Card>
        </div>
        <div className="stack">
          <Card title="Sensitive fields">
            <CodeBlock code={SNIPPETS.fields} label="ts" />
          </Card>
          <Card title="Event subscription">
            <CodeBlock code={SNIPPETS.subscribe} label="ts" />
          </Card>
          <Card title="Privacy receipts">
            <CodeBlock code={SNIPPETS.receipt} label="ts" />
          </Card>
          <Card title="Session replay masking">
            <CodeBlock code={SNIPPETS.rrweb} label="ts" />
          </Card>
          <Card title="Lifecycle & emergency controls">
            <CodeBlock code={SNIPPETS.control} label="ts" />
          </Card>
        </div>
      </div>
      <div style={{ marginTop: 16 }}>
        <Card title="API reference" flush>
          <div className="table-wrap" tabIndex={0}>
            <table className="table">
              <thead>
                <tr>
                  <th>Export</th>
                  <th>What it does</th>
                </tr>
              </thead>
              <tbody>
                {API.map(([name, desc]) => (
                  <tr key={name}>
                    <td className="mono small" style={{ whiteSpace: 'nowrap' }}>{name}</td>
                    <td className="small muted">{desc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </>
  );
}
