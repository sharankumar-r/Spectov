# ShadowGate

> **Status**: Hackathon prototype, not production-ready.
>
> Client-side data minimisation and egress containment SDK for modern web applications. Reduces accidental data leakage and supports data minimisation.

---

## The Problem

Modern web apps embed dozens of third-party scripts (analytics tags, ad conversion pixels, session replay tools, error monitors). Independent studies (Princeton Web Transparency Project) showed session replay and marketing tags routinely collect passwords, personal identifiers, and health inputs from DOM fields. Ad pixels also hash emails and phone numbers client-side with SHA-256 before transmission (`GET /tr?ev=Lead&em=<hash>&ph=<hash>`), which regulators treat as regulated personal data.

**ShadowGate** loads first on a web page and enforces declarative egress policies locally before bytes leave the browser—with zero backend dependencies and zero raw secret storage or logging.

---

## 3-Line Integration

```html
<script src="/shadowgate.iife.js"></script>
<script>
  ShadowGate.init({ mode: 'enforce', firstPartyOrigins: [location.origin], policies: [{ match: '*', defaultAction: 'redact' }], onError: 'fail-closed' });
</script>
```

---

## Architecture

```mermaid
flowchart TD
    A["Sensitive DOM Inputs (type, autocomplete, selector)"] -->|Debounced 150ms| B["Value-Taint Engine (Encoders + SHA-256 + Ephemeral HMAC)"]
    B --> C["In-Memory Aho-Corasick Automaton"]
    D["Outbound Channels: fetch, XHR, sendBeacon, Image.src, WebSocket, Form"] --> E["Payload Normaliser (JSON, Query, FormData, Text)"]
    E --> F["Multi-Pass Scanner (Taint Automaton + Verhoeff/Luhn/GSTIN/PAN/Email Recognisers)"]
    C --> F
    F --> G["Deterministic Policy Engine (allow, redact, generalise, drop, block, log_only)"]
    G -->|Cleaned / Blocked Egress| H["Browser Network Stack"]
    G -->|Zero-Secret Metadata| I["Audit Ledger, Live Egress Panel & Privacy Receipt"]
```

---

## Benchmark Summary (`shadowbench.v1`)

All metrics below are generated directly from [`bench/results/REPORT.md`](bench/results/REPORT.md) by running `pnpm bench` against Playwright Chromium (`133.0.6943.16`), live mock collectors (`http://127.0.0.1:4400`), 46 deterministic channel × encoding sensitive cases, 120 non-sensitive clean payloads, and 200 in-page latency measurements (`performance.now()`):

| Configuration | Leakage Rate (Canaries Leaked) | Recall (Leaks Prevented) | Precision | F1 | False-Positive Rate (Clean Set) | Analytics Preserved | Added Latency (p50 / p95) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **no-protection** | 100.00% (46 / 46) | 0.00% (0 / 46) | 100.00% (0 / 0) | 0.00% | 0.00% (0 / 120) | 100.00% (120 / 120) | 4.5 ms / 5.6 ms |
| **domain-blocklist** | 89.13% (41 / 46) | 10.87% (5 / 46) | 100.00% (5 / 5) | 19.61% | 0.00% (0 / 120) | 100.00% (120 / 120) | 4.8 ms / 6.3 ms |
| **raw-regex** | 65.22% (30 / 46) | 34.78% (16 / 46) | 41.03% (16 / 39) | 37.65% | 19.17% (23 / 120) | 80.83% (97 / 120) | 4.4 ms / 5.8 ms |
| **shadowgate** | 0.00% (0 / 46) | 100.00% (46 / 46) | 100.00% (46 / 46) | 100.00% | 0.00% (0 / 120) | 100.00% (120 / 120) | 5 ms / 7.1 ms |

*Scope note: `100.00% (46 / 46)` recall covers the in-scope `shadowbench.v1` matrix (8 channels × 6 encodings across email, phone, Aadhaar, PAN, and health free text) relative to the `no-protection` (0/46), `domain-blocklist` (5/46), and `raw-regex` (16/46) baselines.*

---

## Supported & Unsupported Coverage

| Category | Status | Reference |
| :--- | :--- | :--- |
| `fetch` (JSON, query, Request, Blob), `XMLHttpRequest`, `navigator.sendBeacon` (string & async Blob keepalive re-send), `HTMLImageElement.src` / `setAttribute` / `new Image()`, `WebSocket.send`, `HTMLFormElement.submit` | Covered (Chromium & Firefox verified) | [docs/COVERAGE.md](docs/COVERAGE.md) |
| Variants: raw, trimmed, case, stripped, digits, E.164 phone, URL-encoded, form-encoded, Base64, Base64url, unsalted SHA-256/SHA-1, custom chains | Covered | [docs/COVERAGE.md](docs/COVERAGE.md) |
| Deterministic checks: Verhoeff (Aadhaar), Luhn (Card), Mod-36 (GSTIN), PAN, IFSC, UPI vs. Email, Indian Mobile, DOB | Covered (`detector.v1`: 100.00% P/R across 240 cases via `pnpm detector:metrics`) | [reports/detector-metrics.md](reports/detector-metrics.md) |
| **Unknown random-salted hashes & keyed HMACs** | **Unsupported** (irreversible without key/salt) | [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) |
| **WebRTC DataChannels, SSE, Service Worker fetches, CSS assets, cross-origin iframes, server HTTP 301/302 redirects** | **Unsupported** (outside DOM script trust boundary) | [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) |

---

## Install, Demo, Build & Verification

Prerequisites: Node 20+, pnpm 9+

```bash
# 1. Install pinned workspace dependencies
pnpm install

# 2. Run the CareNow demo (:3000), local mock collector (:4400) and ShadowGate console (:3001) together
pnpm dev

# 3. Build ESM/IIFE SDK bundle + static CareNow bundle
pnpm build
# Measured output: packages/shadowgate/dist/shadowgate.iife.js = 128,866 bytes (125.85 KB raw, 35,683 bytes / 34.85 KB gzipped)

# 4. Run full verification gate (typecheck, lint, unit/property/fixture tests, E2E, smoke bench)
pnpm verify

# 5. Run full ShadowBench matrix (generates bench/results/REPORT.md and docs/COVERAGE.md)
pnpm bench

# 6. Run Firefox Playwright protection E2E test
pnpm e2e:firefox
```

### ShadowGate Console (`apps/console`)
A dark operations console at `http://127.0.0.1:3001` with Command Centre, Live Egress, Taint Explorer, Destinations, Privacy Ledger, Policies, Detection, Configuration, ShadowBench, Test Scenarios, Reports, SDK Integration, Documentation and Settings. Protected CareNow pages act as sensors: they forward ShadowGate's metadata-only audit events and a value-free taint summary to the collector's control plane (`/__ledger`, `/__sensor`, `/__stream`), and they apply policies that are published from the console (`/__config`) after checking them against the SDK schema. The console never receives raw values.

The CareNow demo is a 5-step booking flow: patient, appointment, health, review and confirmation. The confirmation page reads the collector's records back to show what each vendor received, with values masked. It can also run a side-by-side OFF vs ON comparison that uses the collector records as the source of truth.

### Demo Vendor & Static Deployment Notes
- **CareNow Demo (`apps/carenow`)**: Uses GA-style analytics, an explicitly labelled **Ad Pixel STUB** mimicking SHA-256 advanced matching (`/tr?ev=Lead&em=...&ph=...`), `rrweb` snapshots every 2s (`/replay`), and `@sentry/browser` configured with a localhost `transport` option (`/sentry/envelope`) targeting `http://127.0.0.1:4400` (`apps/collector`) with zero external network traffic.
- **Static Deployment Mode (Vercel / Netlify)**: When deployed outside `localhost`/`127.0.0.1` (or with `?collector=broadcast`), CareNow switches seamlessly to an in-browser `BroadcastChannel('shadowgate-collector')` mock collector mode so the demo runs serverless while ShadowGate intercepts and renders live telemetry in the Egress Panel and Privacy Receipt.

---

## Threat Model & Limits

ShadowGate reduces accidental data leakage by semi-trusted third-party scripts loaded after ShadowGate. It is **not** designed to defeat malicious page owners, scripts executing before ShadowGate caches native prototypes, cross-origin iframes, browser extensions, CSS side-channels, unknown salted hashes, or server-side redirects. Full boundaries are documented in [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
