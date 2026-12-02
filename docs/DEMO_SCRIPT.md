# ShadowGate 3-Minute Demo Script

All numbers referenced below come directly from generated benchmark artifacts ([`bench/results/REPORT.md`](../bench/results/REPORT.md), fixture `shadowbench.v1`, command `pnpm bench`).

---

### 0:00–0:25 — CareNow Booking Page & Egress Risk
- Open `http://127.0.0.1:3000/?shadowgate=off` (`pnpm dev`).
- Walk through the **Book a consultation** form on CareNow: enter synthetic patient name (`Ananya Rao`), mobile (`+91 9876543210`), email (`ananya.rao.demo@example.com`), DOB (`15/08/1994`), city (`Bengaluru`), free-text symptoms (`Persistent chest pain and shortness of breath`), and optional Aadhaar (`234567890124`).
- Explain the real-world risk: first-party pages embed third-party analytics, ad pixels, session replay (`rrweb`), and error trackers (`@sentry/browser`) that automatically harvest form values and query parameters without explicit developer awareness.

### 0:25–1:00 — Baseline Failure (`ShadowGate: Off`)
- Click **Continue to Confirm** → **Confirm Booking**.
- Open collector `/__records` (`http://127.0.0.1:4400/__records`):
  - Show **symptoms** leaked inside the `rrweb` `/replay` DOM snapshot batch.
  - Show **email and symptoms** transmitted inside the `/analytics/collect` `form_submit` payload and page URL query string.
  - Show the **Ad Pixel Stub** (`GET /tr?ev=Lead&em=<sha256>&ph=<sha256>`) sending SHA-256 hex digests of the patient's typed email and phone number.

### 1:00–1:50 — Containment in Action (`ShadowGate: On`)
- Toggle the top-bar button to **`ShadowGate: On`** (persisted cleanly in `?shadowgate=on`), reset collector (`/__reset`), and submit the identical booking flow.
- Open the floating **ShadowGate Panel** (Egress Tab):
  - Show redacted payloads (`[REDACTED:EMAIL]`, `[REDACTED:PHONE_IN]`) and stripped pixel hashes (`""`) with zero raw secrets or hashes in the panel UI.
  - Click the `EMAIL (sha256_normalized)` finding to reveal the plain-English explanation: *"this hex string is the SHA-256 of the email you typed"*.
- On the **Done** page, highlight the user **Privacy Receipt**:
  - *"Analytics received: page views. Your email, symptoms, and mobile number were removed before sending."*
- Confirm `/analytics/collect` still received clean `page_view` analytics untouched.

### 1:50–2:30 — ShadowBench Quantitative Evaluation (`pnpm bench`)
- Present the [`bench/results/REPORT.md`](../bench/results/REPORT.md) comparison across 46 deterministic matrix cases (8 channels × 6 encodings × 5 data types) and 120 clean payloads:
  - **no-protection**: `0.00% (0 / 46)` recall (`100.00%` leaked), latency p50/p95 `4.5 ms / 5.6 ms`.
  - **domain-blocklist**: `10.87% (5 / 46)` recall (`89.13%` leaked — blocks pixels only), latency `4.8 ms / 6.3 ms`.
  - **raw-regex**: `34.78% (16 / 46)` recall (misses Base64, URL-encoded, SHA-256, PAN, and free-text symptoms) with **`19.17% (23 / 120)` false-positive rate**, latency `4.4 ms / 5.8 ms`.
  - **shadowgate**: **`100.00% (46 / 46)` recall** (`0.00%` leakage on in-scope cases), **`0.00% (0 / 120)` false positives**, **`100.00% (120 / 120)` clean analytics preserved**, and p50/p95 latency `5 ms / 7.1 ms` across 200 requests.

### 2:30–3:00 — Coverage, Threat Model Limitations & 3-Line Integration
- Show the generated channel × encoding grid in [`docs/COVERAGE.md`](COVERAGE.md) (Chromium + Firefox verified).
- Explicitly highlight scope boundaries: ShadowGate **does not** invert unknown random-salted hashes, **does not** inspect WebRTC/Service Worker traffic, and **cannot** re-inspect server-side HTTP 302 redirect hops.
- Close with the 3-line `<script src="/shadowgate.iife.js">` (`34.85 KB` gzipped) integration snippet in `README.md`.
