import {
  type ShadowGateConfig,
  type SensitiveType,
  type EgressEvent,
  type ReceiptSummary,
  type Finding,
  validateConfig,
  createEgressEvent,
} from './schema.js';
import { PolicyEngine } from './policy/engine.js';
import { transformPayload } from './policy/transform.js';
import {
  globalChannelRegistry,
  setInterceptionHandler,
  setEnforcementActive,
  type InterceptionDecision,
} from './intercept/registry.js';
import './intercept/fetch.js';
import './intercept/beacon.js';
import './intercept/xhr.js';
import './intercept/image.js';
import './intercept/websocket.js';
import './intercept/form.js';
import { TaintStore, type TaintSummaryEntry } from './taint/store.js';
import { observeSensitiveInputs } from './taint/capture.js';
import type { MatchResult } from './taint/ahocorasick.js';
import { runDetectorPipeline } from './detect/pipeline.js';
import { AuditLedger } from './ledger/ledger.js';
import { generateReceipt } from './ledger/receipt.js';
import { EgressPanel } from './ui/panel.js';

export * from './schema.js';
export { PolicyEngine } from './policy/engine.js';
export { matchUrlPattern, isFirstPartyOrigin } from './policy/match.js';
export { generaliseValue } from './policy/generalise.js';
export { transformPayload, redactPayload } from './policy/transform.js';
export { AuditLedger } from './ledger/ledger.js';
export {
  parseOutgoingPayload,
  sanitizeDestination,
  type ScannableSegment,
  type ParsedPayload,
} from './payload/parse.js';
export { generateReceipt } from './ledger/receipt.js';
export { TaintStore, type TaintSummaryEntry } from './taint/store.js';
export { globalChannelRegistry, setInterceptionHandler } from './intercept/registry.js';
export { validateVerhoeff, generateVerhoeffCheckDigit } from './detect/verhoeff.js';
export { validateLuhn } from './detect/luhn.js';
export { validateGSTIN, generateGSTINCheckDigit } from './detect/gstin.js';
export * from './detect/recognisers.js';
export * from './detect/pipeline.js';
export { NerClient } from './detect/ner-client.js';
export * from './adapters/rrweb.js';

function computeBodyByteLength(body: unknown, fallback: number): number {
  if (body === null || body === undefined) return fallback;
  if (typeof body === 'string') return body.length;
  if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) return body.byteLength;
  if (typeof Blob !== 'undefined' && body instanceof Blob) return body.size;
  if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) {
    return body.toString().length;
  }
  return fallback;
}

class ShadowGateInstance {
  private config: ShadowGateConfig | null = null;
  private policyEngine: PolicyEngine | null = null;
  private taintStore = new TaintStore();
  private auditLedger = new AuditLedger();
  private panel = new EgressPanel();
  private initialized = false;
  private enabled = false;
  private registeredSelectors = new Set<string>();
  private observerCleanup: (() => void) | null = null;
  private detectorOverride: (() => void) | null = null;
  private listeners = new Set<(event: EgressEvent) => void>();

  public init(config: ShadowGateConfig): void {
    const validated = validateConfig(config);
    if (!validated.success) {
      throw new Error(`ShadowGate initialization failed: ${validated.error?.message}`);
    }

    this.config = validated.data;
    this.policyEngine = new PolicyEngine(this.config);

    if (this.config.sensitiveFieldSelectors) {
      for (const sel of this.config.sensitiveFieldSelectors) {
        this.registeredSelectors.add(sel);
      }
    }

    // Initialize in-memory taint store with configuration
    this.taintStore = new TaintStore({
      fingerprintTtlMs: this.config.fingerprintTtlMs,
      maxFingerprints: this.config.maxFingerprints,
      hashes: this.config.transforms?.hashes ?? true,
      maxPerValueBytes: 1024,
    });
    void this.taintStore.init();

    // Observe sensitive DOM inputs
    if (typeof document !== 'undefined') {
      if (this.observerCleanup) {
        this.observerCleanup();
      }
      this.observerCleanup = observeSensitiveInputs({
        sensitiveFieldSelectors: Array.from(this.registeredSelectors),
        onCapture: (value, type, fieldId) => {
          void this.taintStore.updateField(fieldId, value, type);
        },
      });
    }

    // Set up central synchronous interception + enforcement handler
    setInterceptionHandler((event): InterceptionDecision => {
      if (!this.enabled || !this.config || !this.policyEngine) {
        return { action: 'allow', modified: false };
      }

      const origin =
        typeof window !== 'undefined' && window.location?.origin
          ? window.location.origin
          : '';

      try {
        if (this.detectorOverride) {
          this.detectorOverride();
        }

        const findings: Finding[] = [];
        // Transient map linking findings -> matched substring only for local redaction (never persisted/logged)
        const matchedValues = new Map<Finding, string>();

        if (event.segments && event.segments.length > 0) {
          // 1. Taint Scanner
          for (const segment of event.segments) {
            const matches = this.taintStore.scan(segment.text);
            for (const match of matches) {
              const finding: Finding = {
                type: match.type,
                via: 'taint',
                encoding: match.encoding,
                location: segment.location,
                confidence: 1.0,
                reason: `Observed value taint match (${match.encoding})`,
              };
              findings.push(finding);
              matchedValues.set(finding, match.pattern);
            }
          }

          // 2. Deterministic Detector Pipeline
          const detectorResult = runDetectorPipeline(event.segments, {
            minConfidence: this.config.minConfidence,
            lowConfidenceAction: this.config.lowConfidenceAction,
            maxPayloadBytes: this.config.maxPayloadBytes,
            onTransientMatch: (df, matchedText) => {
              const alreadyTainted = findings.some(
                (f) => f.type === df.type && f.location === df.location,
              );
              if (!alreadyTainted) {
                matchedValues.set(df, matchedText);
              }
            },
          });

          for (const df of detectorResult.findings) {
            const duplicate = findings.some(
              (f) => f.type === df.type && f.location === df.location,
            );
            if (!duplicate) {
              findings.push(df);
            }
          }
        }

        // 3. Evaluate Deterministic Policy Engine
        const evaluated = this.policyEngine.evaluateRequest({
          destination: event.destination,
          channel: event.channel,
          inspectable: event.inspectable,
          findings,
          matchedValues,
        });

        let modified = false;
        let modifiedUrl: string | undefined;
        let modifiedBody: unknown;
        let bytesAfter = event.bytesAfter;

        if (evaluated.overallAction === 'block') {
          bytesAfter = 0;
        } else if (
          evaluated.overallAction === 'redact' ||
          evaluated.overallAction === 'generalise' ||
          evaluated.overallAction === 'drop'
        ) {
          const transformed = transformPayload({
            url: event.rawUrl ?? event.destination,
            body: event.rawBody,
            findingActions: evaluated.findingActions,
          });
          modified = transformed.modified;
          modifiedUrl = transformed.url;
          modifiedBody = transformed.body;
          if (modified) {
            bytesAfter =
              modifiedBody !== undefined && modifiedBody !== null
                ? computeBodyByteLength(modifiedBody, event.bytesAfter)
                : modifiedUrl !== undefined
                  ? modifiedUrl.length
                  : event.bytesAfter;
          }
        }

        // 4. Record zero-secret audit event
        const egressEvent = createEgressEvent({
          channel: event.channel,
          destination: event.destination,
          origin,
          findings,
          action: evaluated.overallAction,
          reason: evaluated.reason,
          bytesBefore: event.bytesBefore,
          bytesAfter,
          overheadMs: event.overheadMs,
          inspectable: event.inspectable,
        });
        this.auditLedger.record(egressEvent);
        this.notify(egressEvent);
        this.panel.refresh();

        return {
          action: evaluated.overallAction,
          modified,
          modifiedUrl,
          modifiedBody,
          blockResponse: this.config.blockResponse ?? '204',
        };
      } catch {
        // Error handling governed by per-destination or fallback onError setting (zero secret logging)
        const failureMode = this.policyEngine.getDestinationFailureMode(event.destination);
        const failAction = failureMode === 'fail-closed' ? 'block' : 'allow';
        const failReason =
          failureMode === 'fail-closed'
            ? 'error_fail_closed: Inspection error aborted outbound transmission'
            : 'error_fail_open_warning: Inspection error encountered; request sent unchanged';

        const errEvent = createEgressEvent({
          channel: event.channel,
          destination: event.destination,
          origin,
          findings: [],
          action: failAction,
          reason: failReason,
          bytesBefore: event.bytesBefore,
          bytesAfter: failAction === 'block' ? 0 : event.bytesBefore,
          overheadMs: event.overheadMs,
          inspectable: 'no',
        });
        this.auditLedger.record(errEvent);
        this.notify(errEvent);
        this.panel.refresh();

        return {
          action: failAction,
          modified: false,
          blockResponse: this.config.blockResponse ?? '204',
        };
      }
    });

    // Duplicate-init protection: only install wrappers if not already installed
    if (!this.initialized) {
      globalChannelRegistry.installAll();
    }

    this.panel.setProvider({
      getEvents: () => this.auditLedger.getEvents(),
      getStatus: () => this.getStatus() as any,
      getPolicies: () => this.config?.policies ?? [],
      onEmergencyDisable: () => this.disable(),
      onEmergencyEnable: () => this.enable(),
    });

    this.initialized = true;
    this.enabled = true;
    setEnforcementActive(this.config.mode === 'enforce');

    if (this.config.panel) {
      this.panel.mount();
    } else {
      this.panel.unmount();
    }
  }

  public registerField(selector: string, _options?: object): void {
    this.registeredSelectors.add(selector);
  }

  public async taint(value: string, type: SensitiveType): Promise<void> {
    await this.taintStore.taint(value, type);
  }

  public scanTaint(payload: string): MatchResult[] {
    return this.taintStore.scan(payload);
  }

  public getStatus(): object {
    const policyState = !this.initialized
      ? 'uninitialized'
      : !this.enabled
        ? 'disabled'
        : this.config?.mode ?? 'uninitialized';

    return {
      initialized: this.initialized,
      enabled: this.enabled,
      disabled: !this.enabled,
      policyState,
      mode: this.config?.mode ?? 'uninitialized',
      panelMounted: this.panel.isMounted(),
      registeredSelectors: Array.from(this.registeredSelectors),
      policyCount: this.config?.policies.length ?? 0,
    };
  }

  public disable(): void {
    this.enabled = false;
    setEnforcementActive(false);
    this.panel.refresh();
  }

  public enable(): void {
    if (this.initialized) {
      this.enabled = true;
      setEnforcementActive(this.config?.mode === 'enforce');
      this.panel.refresh();
    }
  }

  /**
   * Subscribe to audit events as they are recorded. Listeners receive the same metadata-only
   * EgressEvent stored in the ledger. Returns an unsubscribe function.
   */
  public subscribe(listener: (event: EgressEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(event: EgressEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // A faulty subscriber must never affect enforcement
      }
    }
  }

  /** Value-free summary of observed sensitive fields and their generated variant encodings. */
  public taintSummary(): TaintSummaryEntry[] {
    return this.taintStore.summary();
  }

  public ledger(): EgressEvent[] {
    return this.auditLedger.getEvents();
  }

  public receipt(): ReceiptSummary {
    return generateReceipt(
      this.auditLedger.getEvents(),
      typeof window !== 'undefined' ? (window.location?.origin ?? '') : '',
    );
  }

  /**
   * Internal testing hook to inject detector failure scenarios (fail-open / fail-closed verification).
   */
  public __setDetectorOverride(fn: (() => void) | null): void {
    this.detectorOverride = fn;
  }

  public destroy(): void {
    if (this.observerCleanup) {
      this.observerCleanup();
      this.observerCleanup = null;
    }

    this.detectorOverride = null;
    setEnforcementActive(false);
    setInterceptionHandler(null);
    globalChannelRegistry.uninstallAll();

    this.taintStore.clear();
    this.auditLedger.clear();
    this.panel.unmount();
    this.registeredSelectors.clear();

    this.config = null;
    this.policyEngine = null;
    this.initialized = false;
    this.enabled = false;
  }
}

export const ShadowGate = new ShadowGateInstance();

if (typeof window !== 'undefined') {
  (window as any).ShadowGate = ShadowGate;
}

export default ShadowGate;
