# ShadowGate Egress Coverage Matrix

This document tracks all browser egress channels, their observation status, inspectability, and the automated tests proving coverage across project phases.

## 1. Channel Coverage Status (Phase 2 - Interception Core)

All six primary browser egress channels are **observed** in monitor mode with zero behavioral change, byte-identical transmission, and strict lifecycle uninstallation restoring original native functions and prototype setters.

| Channel | Category | Target API | Status | Inspectability | Test Spec Reference |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `fetch` | HTTP API | `window.fetch` | **observed** | Yes (text, JSON, URL-encoded, cloned Request body) | [`packages/shadowgate/test/intercept/channels.test.ts`](file:///d:/Spectov/Spectov/packages/shadowgate/test/intercept/channels.test.ts)<br>[`e2e/collector.spec.ts`](file:///d:/Spectov/Spectov/e2e/collector.spec.ts) |
| `xhr` | HTTP API | `XMLHttpRequest.prototype.open` / `send` / `setRequestHeader` | **observed** | Yes (text, FormData, URL-encoded) | [`packages/shadowgate/test/intercept/channels.test.ts`](file:///d:/Spectov/Spectov/packages/shadowgate/test/intercept/channels.test.ts)<br>[`e2e/collector.spec.ts`](file:///d:/Spectov/Spectov/e2e/collector.spec.ts) |
| `beacon` | Telemetry | `navigator.sendBeacon` | **observed** | Yes (strings, Blobs read asynchronously for ledger) | [`packages/shadowgate/test/intercept/channels.test.ts`](file:///d:/Spectov/Spectov/packages/shadowgate/test/intercept/channels.test.ts)<br>[`e2e/collector.spec.ts`](file:///d:/Spectov/Spectov/e2e/collector.spec.ts) |
| `image` | DOM Pixel | `HTMLImageElement.prototype.src` setter / `setAttribute('src')` / `new Image()` | **observed** | Yes (URL query parameters and path) | [`packages/shadowgate/test/intercept/channels.test.ts`](file:///d:/Spectov/Spectov/packages/shadowgate/test/intercept/channels.test.ts)<br>[`e2e/collector.spec.ts`](file:///d:/Spectov/Spectov/e2e/collector.spec.ts) |
| `websocket` | Real-time | `WebSocket.prototype.send` | **observed** | Partial (text/JSON frames inspectable; binary frames reported uninspectable: `no`) | [`packages/shadowgate/test/intercept/channels.test.ts`](file:///d:/Spectov/Spectov/packages/shadowgate/test/intercept/channels.test.ts)<br>[`e2e/collector.spec.ts`](file:///d:/Spectov/Spectov/e2e/collector.spec.ts) |
| `form` | Navigation | `HTMLFormElement.prototype.submit` / submit events | **observed** | Yes (standard inputs, FormData serialization) | [`packages/shadowgate/test/intercept/channels.test.ts`](file:///d:/Spectov/Spectov/packages/shadowgate/test/intercept/channels.test.ts)<br>[`e2e/collector.spec.ts`](file:///d:/Spectov/Spectov/e2e/collector.spec.ts) |

---

## 2. Unsupported Transports

The following transports operate outside the DOM/window JavaScript execution context or lack synchronous interception hooks without requiring custom service workers or native browser extensions, and are classified as unsupported (reported with `inspectable: 'no'` where applicable, never as safe):

1. **WebRTC Data Channels** (`RTCDataChannel.prototype.send`): Peer-to-peer UDP/SCTP channels bypassing standard HTTP/WebSocket egress paths.
2. **EventSource / Server-Sent Events (SSE)**: Primarily unidirectional incoming streams; initial HTTP connection query parameters cannot be altered mid-flight once issued.
3. **Service Worker Fetches**: Network requests initiated within dedicated Service Workers, Shared Workers, or background sync workers running outside the window script context.
4. **Top-Level Navigations** (`window.location.href`, `window.open`, `<meta http-equiv="refresh">`): Full page navigations that tear down the current script runtime and transfer state via query strings.
5. **CSS and Font Asset Egress**: Declarative stylesheet requests, `@font-face` downloads, and cursor/background image loads issued directly by the browser CSS rendering engine.
6. **Cross-Origin Iframes**: Embedded third-party iframes hosted on foreign origins governed by browser cross-origin boundaries.
7. **Ping Attribute**: Hyperlink `<a href="..." ping="...">` beacon pings sent natively by the browser upon click.

---

## 3. Redirect Behavior & Limitations

- **Client-Side Egress Interception Boundary**: Interception wraps the initial outbound call (`fetch`, `XMLHttpRequest.open/send`, etc.) before the request is handed to the browser networking stack.
- **Server-Side Redirects (HTTP 301/302/303/307/308)**: When an endpoint responds with an HTTP redirect, the browser's native network stack follows the `Location` header transparently without re-invoking `window.fetch` or `XMLHttpRequest.prototype.open`.
- **Limitation**: If a permitted first-party endpoint issues a 302 redirecting to a hostile third-party tracker with query parameters intact, browser-level script interception cannot intercept the subsequent hop.
- **Mitigation & Positioning**: As stated in [`docs/THREAT_MODEL.md`](file:///d:/Spectov/Spectov/docs/THREAT_MODEL.md), ShadowGate secures client-side egress originating from the page runtime; first-party servers must enforce appropriate back-end redirect validation.
