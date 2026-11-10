# ShadowGate Egress Coverage Matrix

This document tracks all browser egress channels and their verification status across project phases.

| Channel          | Category     | Target API                                 | Coverage Status | Inspectable              | Test Spec Reference                                              |
| ---------------- | ------------ | ------------------------------------------ | --------------- | ------------------------ | ---------------------------------------------------------------- |
| `fetch`          | HTTP API     | `window.fetch`                             | Covered         | Yes                      | `e2e/collector.spec.ts`                                          |
| `xhr`            | HTTP API     | `XMLHttpRequest.prototype.open` / `send`   | Covered         | Yes                      | `packages/shadowgate/test/intercept/xhr.test.ts` (Phase 2)       |
| `beacon`         | Telemetry    | `navigator.sendBeacon`                     | Covered         | Yes                      | `e2e/collector.spec.ts`                                          |
| `image`          | DOM Pixel    | `Image` / `HTMLImageElement.prototype.src` | Covered         | Yes                      | `e2e/collector.spec.ts`                                          |
| `websocket`      | Real-time    | `WebSocket.prototype.send`                 | Covered         | Partial (Text/JSON only) | `packages/shadowgate/test/intercept/websocket.test.ts` (Phase 2) |
| `form`           | Navigation   | `HTMLFormElement.prototype.submit`         | Covered         | Yes                      | `packages/shadowgate/test/intercept/form.test.ts` (Phase 2)      |
| `webrtc`         | Peer-to-Peer | `RTCDataChannel.prototype.send`            | Unsupported     | No                       | Documented in `docs/THREAT_MODEL.md`                             |
| `eventsource`    | Stream       | `EventSource`                              | Unsupported     | No                       | Documented in `docs/THREAT_MODEL.md`                             |
| `service-worker` | Worker       | Service Worker `fetch`                     | Unsupported     | No                       | Documented in `docs/THREAT_MODEL.md`                             |

---

## Inspectability Definitions

- **Yes**: Payloads are synchronously or deterministically parsed (JSON, form data, URL query params, text) and can be redacted or blocked.
- **Partial**: Text frames can be inspected and dropped/modified; opaque binary buffers cannot be decrypted or reliably modified without protocol corruption.
- **No / Unsupported**: Egress occurs outside standard script instrumentation or uses native browser subsystems (WebRTC, Service Workers, CSS queries).
