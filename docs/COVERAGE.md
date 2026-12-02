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

---

## 4. Supported Transformations & Value-Taint Matrix (Phase 3)

ShadowGate implements bounded, ahead-of-time transformation-aware string matching using a single-pass Aho-Corasick automaton. Protected values captured at the input boundary are recognized in outgoing payloads across raw, normalized, and explicitly supported transformed forms.

| Transformation | Category | Status | Notes & Matching Guarantees | Test Spec Reference |
| :--- | :--- | :--- | :--- | :--- |
| `raw` | Identity | **Supported** | Exact verbatim input value | [`encoders.test.ts`](file:///d:/Spectov/Spectov/packages/shadowgate/test/taint/encoders.test.ts) |
| `trimmed` | Normalization | **Supported** | Strips leading and trailing whitespace | [`encoders.test.ts`](file:///d:/Spectov/Spectov/packages/shadowgate/test/taint/encoders.test.ts) |
| `lowercase` | Normalization | **Supported** | Case-insensitive match for case-agnostic egress | [`encoders.test.ts`](file:///d:/Spectov/Spectov/packages/shadowgate/test/taint/encoders.test.ts) |
| `uppercase` | Normalization | **Supported** | Uppercase variant matching | [`encoders.test.ts`](file:///d:/Spectov/Spectov/packages/shadowgate/test/taint/encoders.test.ts) |
| `stripped` | Normalization | **Supported** | Strips whitespace, dashes, punctuation, delimiters | [`encoders.test.ts`](file:///d:/Spectov/Spectov/packages/shadowgate/test/taint/encoders.test.ts) |
| `digits` | Extraction | **Supported** | Extracts digits only (phones, payment cards, national IDs) | [`encoders.test.ts`](file:///d:/Spectov/Spectov/packages/shadowgate/test/taint/encoders.test.ts) |
| `e164` | Formatting | **Supported** | Formats 10-digit phones as `+91XXXXXXXXXX` and `91XXXXXXXXXX` | [`encoders.test.ts`](file:///d:/Spectov/Spectov/packages/shadowgate/test/taint/encoders.test.ts) |
| `urlenc` | Encoding | **Supported** | Standard `encodeURIComponent` URL query parameters | [`encoders.test.ts`](file:///d:/Spectov/Spectov/packages/shadowgate/test/taint/encoders.test.ts)<br>[`scanner.test.ts`](file:///d:/Spectov/Spectov/packages/shadowgate/test/taint/scanner.test.ts) |
| `form` | Encoding | **Supported** | `application/x-www-form-urlencoded` (`+` for spaces) | [`encoders.test.ts`](file:///d:/Spectov/Spectov/packages/shadowgate/test/taint/encoders.test.ts)<br>[`scanner.test.ts`](file:///d:/Spectov/Spectov/packages/shadowgate/test/taint/scanner.test.ts) |
| `base64` | Encoding | **Supported** | Standard Base64 string representations | [`encoders.test.ts`](file:///d:/Spectov/Spectov/packages/shadowgate/test/taint/encoders.test.ts)<br>[`scanner.test.ts`](file:///d:/Spectov/Spectov/packages/shadowgate/test/taint/scanner.test.ts) |
| `base64url` | Encoding | **Supported** | URL-safe Base64 (`-`, `_`, stripped padding `=`) | [`encoders.test.ts`](file:///d:/Spectov/Spectov/packages/shadowgate/test/taint/encoders.test.ts) |
| `sha256_normalized` | Cryptographic Hash | **Supported** | Unsalted SHA-256 of lowercase/trimmed token (Meta/Google ad pixel standard) | [`encoders.test.ts`](file:///d:/Spectov/Spectov/packages/shadowgate/test/taint/encoders.test.ts)<br>[`scanner.test.ts`](file:///d:/Spectov/Spectov/packages/shadowgate/test/taint/scanner.test.ts) |
| `sha256_raw` | Cryptographic Hash | **Supported** | Unsalted SHA-256 of verbatim token | [`encoders.test.ts`](file:///d:/Spectov/Spectov/packages/shadowgate/test/taint/encoders.test.ts) |
| `sha1` | Cryptographic Hash | **Supported** | Unsalted SHA-1 hex digest | [`encoders.test.ts`](file:///d:/Spectov/Spectov/packages/shadowgate/test/taint/encoders.test.ts) |
| `custom` | Application Pipeline | **Supported** | Site-owner registered transform chains executed in declared order | [`encoders.test.ts`](file:///d:/Spectov/Spectov/packages/shadowgate/test/taint/encoders.test.ts) |
| `random_salted_hash` | Cryptography | **Unsupported** | Mathematically irreversible without knowledge of the salt. Never claimed as detected. | [`scanner.test.ts`](file:///d:/Spectov/Spectov/packages/shadowgate/test/taint/scanner.test.ts) |
| `keyed_hmac` | Cryptography | **Unsupported** | Keyed HMACs with unknown secret keys are pseudorandom. Never claimed as detected. | [`docs/THREAT_MODEL.md`](file:///d:/Spectov/Spectov/docs/THREAT_MODEL.md) |
| `client_encryption` | Cryptography | **Unsupported** | Public-key or AES-GCM ciphertexts are indistinguishable from noise. Reported `inspectable: 'no'`. | [`scanner.test.ts`](file:///d:/Spectov/Spectov/packages/shadowgate/test/taint/scanner.test.ts) |

### Cryptographic Boundary & Threat Model Limits

1. **No Arbitrary Hash Inversion**: ShadowGate does **not** claim to reverse arbitrary cryptographic one-way hashes. Detection operates by forward-computing unsalted SHA-256/SHA-1 digests of observed input tokens ahead-of-time in volatile memory and matching their hex signatures in egress traffic.
2. **Salted Hashes and Keyed HMACs**: Third-party trackers utilizing private random salts or server-held secret keys produce cryptographically irreversible digests that cannot be correlated without key disclosure. ShadowGate explicitly reports these as undetected, without false-positive claims.
3. **Ephemeral In-Memory HMAC Identifiers**: Plain unsalted hashes of emails or phone numbers can be dictionary-attacked. To prevent persistent fingerprinting across browsing sessions, ShadowGate generates a volatile random-key WebCrypto HMAC key on session startup. This key is never stored, persisted, or exported.

---

## 5. Policy Enforcement & Channel Semantics (Phase 5)

| Action | Channel Behavior & Structural Guarantee | Reference |
| :--- | :--- | :--- |
| `allow` / `log_only` | Forward original destination and payload untouched (first-party defaults to `allow` with audit logging) | [`policy/engine.ts`](file:///d:/Spectov/Spectov/packages/shadowgate/src/policy/engine.ts) |
| `redact` | Replace matched sensitive values with `[REDACTED:<TYPE>]` (`""` in hash positions), preserving valid JSON/form-encoding/FormData | [`policy/transform.ts`](file:///d:/Spectov/Spectov/packages/shadowgate/src/policy/transform.ts) |
| `generalise` | Generalise precision: DOB -> age band, Address -> city, Phone -> last 2 digits (`********XX`) | [`policy/generalise.ts`](file:///d:/Spectov/Spectov/packages/shadowgate/src/policy/generalise.ts) |
| `drop` | Remove sensitive object keys, URL query params, or form fields while keeping safe fields | [`policy/transform.ts`](file:///d:/Spectov/Spectov/packages/shadowgate/src/policy/transform.ts) |
| `block` | `fetch`: resolve HTTP 204 (or reject); `XHR`: readyState 4 / status 0; `sendBeacon`: return `true`; `image`: dispatch `error`; `WebSocket.send`: silent drop; `form`: prevent submit | [`policy/enforce.test.ts`](file:///d:/Spectov/Spectov/packages/shadowgate/test/policy/enforce.test.ts) |
| `REVIEW` (Unsupported) | Intentionally unsupported & listed under Proposed: synchronous DOM egress APIs cannot pause execution for human review | [`docs/ARCHITECTURE.md`](file:///d:/Spectov/Spectov/docs/ARCHITECTURE.md) |
