# ShadowGate Egress Coverage Matrix

> Auto-generated from ShadowBench evaluation results (`shadowbench.v1`, run `2026-12-02T02:53:57.478Z`).

## 1. Channel × Encoding Protection Grid

| Channel | plain | URL-encoded | base64 | lowercase-normalised | SHA-256 | nested-JSON |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `fetch-JSON` | ✅ Covered | ✅ Covered | ✅ Covered | ✅ Covered | ✅ Covered | ✅ Covered |
| `fetch-query` | ✅ Covered | ✅ Covered | ✅ Covered | ✅ Covered | ✅ Covered | ❌ Not Covered / N/A |
| `XHR-form` | ✅ Covered | ✅ Covered | ✅ Covered | ✅ Covered | ✅ Covered | ✅ Covered |
| `beacon-string` | ✅ Covered | ✅ Covered | ✅ Covered | ✅ Covered | ✅ Covered | ✅ Covered |
| `beacon-Blob` | ✅ Covered | ✅ Covered | ✅ Covered | ✅ Covered | ✅ Covered | ✅ Covered |
| `image-pixel` | ✅ Covered | ✅ Covered | ✅ Covered | ✅ Covered | ✅ Covered | ❌ Not Covered / N/A |
| `WebSocket` | ✅ Covered | ✅ Covered | ✅ Covered | ✅ Covered | ✅ Covered | ✅ Covered |
| `rrweb-snapshot` | ✅ Covered | ✅ Covered | ✅ Covered | ✅ Covered | ✅ Covered | ✅ Covered |

---

## 2. Cross-Browser Compatibility Notes

- **Chromium**: All E2E egress channels, value-taint, CareNow 3-page workflow, and axe-core checks pass.
- **Firefox**: 2/2 passed in Firefox 134.0 via `pnpm e2e:firefox` (`e2e/enforcement.spec.ts`: control leak test + enforce protection test).

---

## 3. Unsupported Transports & Cryptographic Boundaries

The following paths remain outside the client-side script execution boundary and are **never reported as safe** (flagged `inspectable: 'no'` when encountered via wrapped APIs, or classified unsupported in threat model):

1. **WebRTC Data Channels** (`RTCDataChannel.prototype.send`): Peer-to-peer UDP/SCTP channels bypass HTTP/WebSocket egress instrumentation.
2. **EventSource / Server-Sent Events (SSE)**: Query parameters on initial SSE connection cannot be altered asynchronously mid-stream.
3. **Service Worker Fetches & Background Sync**: Requests initiated outside the page DOM runtime.
4. **Top-Level Navigations & Redirect Hops** (HTTP 301/302/303/307/308): Subsequent server-initiated hops after an allowed request are transparent to browser JS interceptors.
5. **CSS, Font Asset Egress & Cross-Origin Iframes**: Browser rendering engine fetches and cross-origin iframe boundaries.
6. **Unknown Salted Hashes & Keyed HMACs**: Random-salted or secret-keyed cryptographic digests cannot be inverted without salt/key knowledge and are explicitly classified unsupported.
