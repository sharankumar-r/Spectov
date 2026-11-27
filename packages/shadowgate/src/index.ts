import {
  type ShadowGateConfig,
  type SensitiveType,
  type EgressEvent,
  type ReceiptSummary,
  validateConfig,
  createEgressEvent,
} from './schema.js';
import { PolicyEngine } from './policy/engine.js';
import { globalChannelRegistry, setInterceptionHandler } from './intercept/registry.js';
import './intercept/fetch.js';
import './intercept/beacon.js';
import './intercept/xhr.js';
import './intercept/image.js';
import './intercept/websocket.js';
import './intercept/form.js';
import { TaintStore } from './taint/store.js';
import { AuditLedger } from './ledger/ledger.js';
import { generateReceipt } from './ledger/receipt.js';
import { EgressPanel } from './ui/panel.js';

export * from './schema.js';
export { PolicyEngine } from './policy/engine.js';
export { AuditLedger } from './ledger/ledger.js';
export { generateReceipt } from './ledger/receipt.js';
export { TaintStore } from './taint/store.js';
export { globalChannelRegistry, setInterceptionHandler } from './intercept/registry.js';

class ShadowGateInstance {
  private config: ShadowGateConfig | null = null;
  private policyEngine: PolicyEngine | null = null;
  private taintStore = new TaintStore();
  private auditLedger = new AuditLedger();
  private panel = new EgressPanel();
  private initialized = false;
  private enabled = false;
  private registeredSelectors = new Set<string>();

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

    // Set up central interception handler for audit ledger
    setInterceptionHandler((event) => {
      if (!this.enabled) return;

      const origin =
        typeof window !== 'undefined' && window.location?.origin
          ? window.location.origin
          : '';

      const isFirstParty =
        this.config?.firstPartyOrigins.some((fpo) => {
          try {
            return event.destination.startsWith(fpo);
          } catch {
            return false;
          }
        }) ?? false;

      const action = isFirstParty
        ? 'allow'
        : this.config?.mode === 'monitor'
          ? 'log_only'
          : 'allow';
      const reason = isFirstParty
        ? 'first_party'
        : this.config?.mode === 'monitor'
          ? 'monitor_mode'
          : 'rule_match';

      const egressEvent = createEgressEvent({
        channel: event.channel,
        destination: event.destination,
        origin,
        findings: [],
        action,
        reason,
        bytesBefore: event.bytesBefore,
        bytesAfter: event.bytesAfter,
        overheadMs: event.overheadMs,
        inspectable: event.inspectable,
      });

      this.auditLedger.record(egressEvent);
    });

    // Duplicate-init protection: only install if not already installed
    if (!this.initialized) {
      globalChannelRegistry.installAll();
    }

    if (this.config.panel) {
      this.panel.mount();
    }

    this.initialized = true;
    this.enabled = true;
  }

  public registerField(selector: string, _options?: object): void {
    this.registeredSelectors.add(selector);
  }

  public taint(value: string, type: SensitiveType): void {
    this.taintStore.taint(value, type);
  }

  public getStatus(): object {
    return {
      initialized: this.initialized,
      enabled: this.enabled,
      mode: this.config?.mode ?? 'uninitialized',
      registeredSelectors: Array.from(this.registeredSelectors),
      policyCount: this.config?.policies.length ?? 0,
    };
  }

  public disable(): void {
    this.enabled = false;
  }

  public enable(): void {
    if (this.initialized) {
      this.enabled = true;
    }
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

  public destroy(): void {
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
