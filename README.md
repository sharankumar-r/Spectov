# ShadowGate

> Client-side data minimisation and egress containment SDK for modern web applications. Reduces accidental data leakage and supports data minimisation.

---

## What is ShadowGate?

Websites often leak what users type through third-party scripts installed by the site owner: analytics, advertising conversion pixels, session replay recorders, and error trackers. Academic research (Princeton Web Transparency Project) has demonstrated that session replay tools frequently capture passwords and personal health data. Ad pixels (such as Meta and TikTok) frequently hash form inputs with SHA-256 before transmitting them to tracking endpoints; regulatory authorities (such as the FTC, July 2024) have affirmed that client-side hashed identifiers remain personal data.

**ShadowGate** is a lightweight, dependency-free script loaded first on a web page. It:

1. **Intercepts Outgoing Channels**: Instruments `fetch`, `XMLHttpRequest`, `navigator.sendBeacon`, pixel images (`Image.src`), `WebSocket.send`, and form submissions.
2. **Transient Taint Tracking**: Observes user keystrokes in sensitive input fields, compiling ephemeral variants (normalized, encoded, and hashed) in volatile memory with zero persistence.
3. **Single-Pass Multi-Pattern Detection**: Scans egress payloads using an Aho-Corasick automaton combined with deterministic checksum recognisers (Aadhaar/Verhoeff, Card/Luhn, GSTIN, PAN, Email, Phone).
4. **Policy Enforcement**: Enforces destination policies (`allow`, `redact`, `generalise`, `drop`, `block`, `log_only`).
5. **Transparency**: Provides a real-time egress panel and user privacy receipt—with zero raw secrets stored or displayed by construction.

---

## Monorepo Layout

```
shadowgate/
├── packages/
│   └── shadowgate/       # Core ShadowGate SDK (bundled to ESM & IIFE)
├── apps/
│   ├── collector/        # Node/Express mock telemetry collector on port 4400
│   └── carenow/          # CareNow healthcare demo application (Vite + React)
├── bench/
│   └── shadowbench/      # Performance benchmark suite
├── docs/                 # Threat model, architecture, decisions, coverage specs
└── e2e/                  # Playwright end-to-end egress tests
```

---

## Verification & Build

Prerequisites: Node 20+, pnpm 9+

```bash
# Install dependencies
pnpm install

# Run CareNow demo app & local collector together
pnpm dev

# Run complete verification harness (typecheck, lint, test, e2e, smoke bench)
pnpm verify
```

### Demo Vendor Notice
The CareNow demo (`apps/carenow`) includes a **Pixel STUB** mimicking documented ad-pixel SHA-256 advanced-matching behavior, `rrweb` replay snapshots, GA-style analytics, and `@sentry/browser` with a localhost `transport` option—all reporting strictly to `http://127.0.0.1:4400` (`apps/collector`) with zero external third-party network calls.

---

## Threat Model & Boundaries

ShadowGate reduces accidental data leakage by legitimate third-party scripts. It is **not** designed to defend against malicious page owners, scripts executed before ShadowGate, cross-origin iframes, browser extensions, or unsupported transports (WebRTC, Service Worker fetches). See [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) for full trust boundary specifications.
