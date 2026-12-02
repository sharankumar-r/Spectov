# CareNow Demo Application (ShadowGate Showcase)

CareNow is a 3-page Indian telehealth booking flow (`Book consultation` → `Confirm` → `Done`) instrumented with ShadowGate and simulated third-party tracking scripts reporting exclusively to the local collector (`http://127.0.0.1:4400`).

## Quick Start

```bash
pnpm dev
```

This single command starts both:
- Mock Collector (`http://127.0.0.1:4400`)
- CareNow Demo App (`http://127.0.0.1:3000`)

Use the top-bar toggle **`ShadowGate: On / Off`** (`?shadowgate=on` / `?shadowgate=off`) to reproduce both unprotected leakage and ShadowGate containment identically from a clean state.

## Simulated Vendors (Local Collector Only)

1. **Analytics (`analytics`)**: Sends `page_view` and `form_submit` telemetry to `/analytics/collect`.
2. **Ad Pixel STUB (`fireAdPixelStub`)**: **STUB ONLY** — replicates documented Meta/TikTok Advanced Matching pixel behavior by normalising email/phone, hashing with SHA-256, and sending `GET /tr?ev=Lead&em=<hash>&ph=<hash>` to the local collector (`http://127.0.0.1:4400/tr`). Zero external network calls are made.
3. **Session Replay (`rrweb`)**: Records DOM interactions with `rrweb` and ships event batches every 2 seconds to `/replay`. Protected via `@shadowgate/sdk`'s `maskInputFn` / `maskTextFn` and network-level payload inspection.
4. **Error Tracking (`@sentry/browser`)**: Triggers a deliberate `"booking failed"` exception carrying form state context. Configured with a custom `fetch` `transport` option targeting `http://127.0.0.1:4400/sentry/envelope` because local dev/CI collector hosts do not run a full Sentry ingestion server.
