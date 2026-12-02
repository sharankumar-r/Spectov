/**
 * Live Egress & Status Overlay Panel (Framework-Free)
 * Renders real-time zero-secret telemetry, redacted previews, SHA-256 hash explanations,
 * policy state, unsupported transports notice, emergency kill switch, and benchmark comparison.
 */
import type { EgressEvent, PolicyRule, SensitiveType } from '../schema.js';

export interface PanelDataProvider {
  getEvents: () => EgressEvent[];
  getStatus: () => {
    initialized: boolean;
    enabled: boolean;
    disabled: boolean;
    policyState: string;
    mode: string;
    policyCount: number;
  };
  getPolicies: () => PolicyRule[];
  onEmergencyDisable: () => void;
  onEmergencyEnable: () => void;
}

const FRIENDLY_HASH_LABEL: Record<SensitiveType, string> = {
  EMAIL: 'email',
  PHONE_IN: 'phone number',
  AADHAAR: 'Aadhaar number',
  PAN: 'PAN',
  GSTIN: 'GSTIN',
  IFSC: 'IFSC code',
  UPI: 'UPI ID',
  CARD: 'payment card',
  DOB: 'date of birth',
  NAME: 'name',
  ADDRESS: 'address',
  HEALTH: 'symptoms',
  PASSWORD: 'password',
};

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Reconstructs a safe structural preview from sanitized finding metadata ONLY.
 * Never touches or displays raw secret strings or hex hashes.
 */
function buildRedactedPreview(event: EgressEvent): string {
  if (event.inspectable === 'no') {
    return '[UNINSPECTABLE PAYLOAD — opaque or binary data]';
  }
  if (event.findings.length === 0) {
    return '(clean payload — no sensitive fields detected)';
  }
  if (event.action === 'block') {
    const blockedFields = event.findings.map((f) => `${f.location}: [BLOCKED:${f.type}]`);
    return blockedFields.join(', ');
  }

  const previewMap: Record<string, string> = {};
  for (const f of event.findings) {
    if (f.encoding.includes('sha')) {
      previewMap[f.location] = event.action === 'redact' ? '"" (hash stripped)' : `[HASH:${f.type}]`;
    } else if (event.action === 'redact') {
      previewMap[f.location] = `[REDACTED:${f.type}]`;
    } else if (event.action === 'drop') {
      previewMap[f.location] = `[DROPPED:${f.type}]`;
    } else if (event.action === 'generalise') {
      previewMap[f.location] = `[GENERALISED:${f.type}]`;
    } else {
      previewMap[f.location] = `[DETECTED:${f.type}]`;
    }
  }

  return JSON.stringify(previewMap);
}

export class EgressPanel {
  private mounted = false;
  private expanded = false;
  private activeTab: 'egress' | 'status' = 'egress';
  private provider: PanelDataProvider | null = null;
  private hostEl: HTMLElement | null = null;
  private expandedHashKeys = new Set<string>();
  private benchmarkSummary: string | null = null;
  private benchmarkChecked = false;

  public setProvider(provider: PanelDataProvider): void {
    this.provider = provider;
  }

  public mount(): void {
    if (this.mounted) return;
    this.mounted = true;

    if (typeof document === 'undefined') return;

    const existing = document.getElementById('shadowgate-panel-root');
    if (existing) {
      this.hostEl = existing;
    } else {
      const container = document.createElement('aside');
      container.id = 'shadowgate-panel-root';
      container.setAttribute('aria-label', 'ShadowGate Privacy Panel');
      container.style.cssText =
        'position:fixed;bottom:16px;right:16px;z-index:2147483647;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:13px;line-height:1.45;color:#f8fafc;';
      document.body.appendChild(container);
      this.hostEl = container;
    }

    this.checkBenchmarks();
    this.render();
  }

  private checkBenchmarks(): void {
    if (this.benchmarkChecked || typeof window === 'undefined' || typeof window.fetch !== 'function') {
      return;
    }
    this.benchmarkChecked = true;
    // Safely probe optional static benchmark results (suppress errors if not generated yet)
    try {
      const resPromise = window.fetch('/bench/results/results.json');
      if (resPromise && typeof resPromise.then === 'function') {
        resPromise
          .then(async (res) => {
            if (res && res.ok) {
              const data = await res.json();
              if (data && typeof data === 'object' && (data as any).available !== false) {
                this.benchmarkSummary = `Loaded benchmark results (${JSON.stringify(data).slice(0, 80)}...)`;
                if (this.mounted) this.render();
              }
            }
          })
          .catch(() => {
            // Benchmark artifact not present -> UI displays "run pnpm bench"
          });
      }
    } catch {
      // Ignore in unit tests without fetch
    }
  }

  public unmount(): void {
    this.mounted = false;
    this.expanded = false;
    this.expandedHashKeys.clear();
    if (this.hostEl && this.hostEl.parentNode) {
      this.hostEl.parentNode.removeChild(this.hostEl);
    }
    this.hostEl = null;
  }

  public isMounted(): boolean {
    return this.mounted;
  }

  public refresh(): void {
    if (this.mounted) {
      this.render();
    }
  }

  private render(): void {
    if (!this.hostEl || !this.provider) return;

    const events = this.provider.getEvents();
    const status = this.provider.getStatus();
    const policies = this.provider.getPolicies();

    const blockedCount = events.filter((e) => e.action === 'block').length;
    const redactedCount = events.filter(
      (e) => e.action === 'redact' || e.action === 'drop' || e.action === 'generalise',
    ).length;
    const allowedCount = events.filter((e) => e.action === 'allow').length;

    const statusBadge = status.disabled ? 'DISABLED' : status.mode.toUpperCase();
    const badgeBg = status.disabled ? '#991b1b' : '#065f46';

    let bodyHtml = '';
    if (this.expanded) {
      if (this.activeTab === 'egress') {
        const listHtml =
          events.length === 0
            ? '<p style="color:#cbd5e1;margin:12px 0;">No outbound requests recorded yet.</p>'
            : events
                .slice()
                .reverse()
                .map((ev, revIdx) => {
                  const evIdx = events.length - 1 - revIdx;
                  const maxConf =
                    ev.findings.length > 0
                      ? Math.max(...ev.findings.map((f) => f.confidence))
                      : 1.0;

                  const actionColor =
                    ev.action === 'block'
                      ? '#fca5a5'
                      : ev.action === 'redact' || ev.action === 'drop' || ev.action === 'generalise'
                        ? '#fde047'
                        : '#86efac';

                  const findingsHtml = ev.findings
                    .map((f, fIdx) => {
                      const isHash = f.encoding.toLowerCase().includes('sha');
                      const hashKey = `${ev.id}-${fIdx}`;
                      const isOpen = this.expandedHashKeys.has(hashKey);
                      const label = FRIENDLY_HASH_LABEL[f.type] ?? f.type.toLowerCase();

                      if (isHash) {
                        return `
                          <div style="margin-top:6px;">
                            <button
                              type="button"
                              data-sg-hash-finding="${escapeHtml(hashKey)}"
                              aria-expanded="${isOpen ? 'true' : 'false'}"
                              style="background:#1e3a8a;color:#ffffff;border:1px solid #60a5fa;border-radius:4px;padding:4px 8px;font-size:12px;cursor:pointer;text-align:left;"
                            >
                              ${escapeHtml(f.type)} (${escapeHtml(f.encoding)}) at ${escapeHtml(f.location)} — Inspect hash
                            </button>
                            ${
                              isOpen
                                ? `<div style="margin-top:4px;padding:6px 8px;background:#172554;border-left:3px solid #60a5fa;color:#f8fafc;font-size:12px;">this hex string is the SHA-256 of the ${escapeHtml(label)} you typed</div>`
                                : ''
                            }
                          </div>
                        `;
                      }

                      return `
                        <div style="margin-top:4px;font-size:12px;color:#e2e8f0;">
                          <span style="background:#334155;color:#ffffff;padding:2px 6px;border-radius:3px;">${escapeHtml(f.type)}</span>
                          <span> via ${escapeHtml(f.via)} (${escapeHtml(f.encoding)}) @ ${escapeHtml(f.location)} (${(f.confidence * 100).toFixed(0)}%)</span>
                        </div>
                      `;
                    })
                    .join('');

                  const preview = buildRedactedPreview(ev);

                  return `
                    <article data-sg-event-index="${evIdx}" style="border:1px solid #334155;border-radius:6px;padding:10px;margin-bottom:10px;background:#1e293b;">
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                        <strong style="color:#ffffff;">[${escapeHtml(ev.channel)}] ${escapeHtml(ev.destination)}</strong>
                        <span style="font-weight:700;color:${actionColor};">${escapeHtml(ev.action)}</span>
                      </div>
                      <div style="font-size:12px;color:#cbd5e1;margin-top:4px;">
                        Reason: ${escapeHtml(ev.reason)} | Confidence: ${(maxConf * 100).toFixed(0)}% | Bytes: ${ev.bytesBefore} → ${ev.bytesAfter}
                      </div>
                      <div style="margin-top:6px;padding:6px 8px;background:#0f172a;border-radius:4px;font-family:monospace;font-size:12px;color:#cbd5e1;word-break:break-word;">
                        Preview: ${escapeHtml(preview)}
                      </div>
                      ${findingsHtml}
                    </article>
                  `;
                })
                .join('');

        bodyHtml = `<div role="tabpanel" aria-label="Egress Events" style="max-height:360px;overflow-y:auto;padding-right:4px;">${listHtml}</div>`;
      } else {
        // Status tab
        const categoryCounts: Record<string, number> = {};
        for (const ev of events) {
          for (const f of ev.findings) {
            categoryCounts[f.type] = (categoryCounts[f.type] || 0) + 1;
          }
        }
        const categorySummary =
          Object.keys(categoryCounts).length === 0
            ? 'None yet'
            : Object.entries(categoryCounts)
                .map(([k, v]) => `${k}: ${v}`)
                .join(', ');

        const policiesHtml = policies
          .map(
            (p) =>
              `<li style="margin-bottom:4px;"><code>${escapeHtml(p.match)}</code> → <strong>${escapeHtml(p.defaultAction)}</strong></li>`,
          )
          .join('');

        const benchText = this.benchmarkSummary ?? 'run pnpm bench';

        bodyHtml = `
          <div role="tabpanel" aria-label="ShadowGate Status" style="max-height:360px;overflow-y:auto;font-size:12px;color:#f8fafc;">
            <div style="background:#1e293b;padding:10px;border-radius:6px;margin-bottom:10px;border:1px solid #334155;">
              <div><strong>Policy State:</strong> ${escapeHtml(status.policyState)} (Mode: ${escapeHtml(status.mode)}, Disabled: ${status.disabled ? 'true' : 'false'})</div>
              <div style="margin-top:4px;"><strong>Inspected Requests:</strong> ${events.length} (Allowed: ${allowedCount}, Redacted/Modified: ${redactedCount}, Blocked: ${blockedCount})</div>
              <div style="margin-top:4px;"><strong>Matches by Category:</strong> ${escapeHtml(categorySummary)}</div>
              <div style="margin-top:8px;">
                <button
                  type="button"
                  data-sg-emergency-toggle="true"
                  style="background:${status.disabled ? '#065f46' : '#991b1b'};color:#ffffff;border:1px solid #cbd5e1;border-radius:4px;padding:6px 10px;font-weight:600;cursor:pointer;"
                >
                  ${status.disabled ? 'Re-enable ShadowGate Protection' : 'Emergency Disable ShadowGate'}
                </button>
              </div>
            </div>

            <div style="background:#1e293b;padding:10px;border-radius:6px;margin-bottom:10px;border:1px solid #334155;">
              <strong>Monitored Policies (${policies.length})</strong>
              <ul style="margin:6px 0 0 18px;padding:0;">${policiesHtml}</ul>
            </div>

            <div style="background:#1e293b;padding:10px;border-radius:6px;margin-bottom:10px;border:1px solid #334155;">
              <strong>Known Unsupported Paths</strong>
              <ul style="margin:6px 0 0 18px;padding:0;">
                <li>WebRTC Data Channels &amp; Peer Connections</li>
                <li>Server-side HTTP 301/302 Redirects</li>
                <li>Service Worker Fetches &amp; Cross-Origin Iframes</li>
                <li>Declarative CSS / Font Asset Egress</li>
              </ul>
            </div>

            <div style="background:#1e293b;padding:10px;border-radius:6px;border:1px solid #334155;">
              <strong>Benchmark Comparison:</strong>
              <span>${escapeHtml(benchText)}</span>
            </div>
          </div>
        `;
      }
    }

    this.hostEl.innerHTML = `
      <div style="background:#0f172a;border:1px solid #475569;border-radius:8px;box-shadow:0 10px 25px rgba(0,0,0,0.45);width:${this.expanded ? '460px' : 'auto'};max-width:calc(100vw - 32px);overflow:hidden;">
        <div style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;background:#1e293b;border-bottom:${this.expanded ? '1px solid #334155' : 'none'};gap:10px;">
          <button
            type="button"
            data-sg-toggle="true"
            aria-expanded="${this.expanded ? 'true' : 'false'}"
            style="background:transparent;color:#ffffff;border:none;font-weight:700;font-size:13px;cursor:pointer;padding:2px 4px;display:flex;align-items:center;gap:8px;"
          >
            <span>ShadowGate Panel</span>
            <span style="background:${badgeBg};color:#ffffff;padding:2px 6px;border-radius:4px;font-size:11px;">${escapeHtml(statusBadge)}</span>
            <span style="background:#334155;color:#ffffff;padding:2px 6px;border-radius:999px;font-size:11px;">${events.length} events</span>
          </button>
        </div>
        ${
          this.expanded
            ? `
              <div style="padding:10px 12px;">
                <div role="tablist" aria-label="Panel Sections" style="display:flex;gap:8px;margin-bottom:10px;border-bottom:1px solid #334155;padding-bottom:8px;">
                  <button
                    type="button"
                    role="tab"
                    data-sg-tab="egress"
                    aria-selected="${this.activeTab === 'egress' ? 'true' : 'false'}"
                    style="background:${this.activeTab === 'egress' ? '#2563eb' : '#1e293b'};color:#ffffff;border:1px solid #475569;border-radius:4px;padding:5px 12px;cursor:pointer;font-weight:600;"
                  >
                    Egress (${events.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    data-sg-tab="status"
                    aria-selected="${this.activeTab === 'status' ? 'true' : 'false'}"
                    style="background:${this.activeTab === 'status' ? '#2563eb' : '#1e293b'};color:#ffffff;border:1px solid #475569;border-radius:4px;padding:5px 12px;cursor:pointer;font-weight:600;"
                  >
                    Status
                  </button>
                </div>
                ${bodyHtml}
              </div>
            `
            : ''
        }
      </div>
    `;

    // Bind DOM event listeners cleanly
    const toggleBtn = this.hostEl.querySelector('[data-sg-toggle]');
    toggleBtn?.addEventListener('click', () => {
      this.expanded = !this.expanded;
      this.render();
    });

    const egressTabBtn = this.hostEl.querySelector('[data-sg-tab="egress"]');
    egressTabBtn?.addEventListener('click', () => {
      this.activeTab = 'egress';
      this.render();
    });

    const statusTabBtn = this.hostEl.querySelector('[data-sg-tab="status"]');
    statusTabBtn?.addEventListener('click', () => {
      this.activeTab = 'status';
      this.render();
    });

    const emergencyBtn = this.hostEl.querySelector('[data-sg-emergency-toggle]');
    emergencyBtn?.addEventListener('click', () => {
      if (this.provider?.getStatus().disabled) {
        this.provider.onEmergencyEnable();
      } else {
        this.provider?.onEmergencyDisable();
      }
      this.render();
    });

    const hashButtons = this.hostEl.querySelectorAll('[data-sg-hash-finding]');
    hashButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-sg-hash-finding');
        if (key) {
          if (this.expandedHashKeys.has(key)) {
            this.expandedHashKeys.delete(key);
          } else {
            this.expandedHashKeys.add(key);
          }
          this.render();
        }
      });
    });
  }
}
