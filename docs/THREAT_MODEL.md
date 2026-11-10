# ShadowGate Threat Model & Trust Boundaries

> **Positioning Statement**: ShadowGate reduces accidental data leakage and supports data minimisation in modern web applications. It does NOT claim to block every possible leak, does not promise statutory DPDP compliance certification, does not offer blanket browser-wide isolation, does not reverse arbitrary cryptographic hashes, and does not defend against a malicious page owner.

---

## 1. Executive Summary & Purpose

Modern web applications embed dozens of third-party scripts: marketing tags, ad conversion pixels (Meta Pixel, TikTok Pixel), analytics frameworks (Google Analytics, Mixpanel), session replay recorders (rrweb, FullStory, Hotjar), and error reporting agents (Sentry, Datadog).

Extensive academic research (Englehardt et al., Acar et al., Narayanan et al., Princeton Web Transparency Project) proved that session replay and marketing scripts routinely capture sensitive form inputs—including passwords, healthcare inquiries, and identity tokens—often without developer knowledge. Furthermore, advertising pixels frequently hash personal identifiers (such as emails or phone numbers) using client-side SHA-256 before transmission to evade superficial regex filters; regulatory bodies (such as the FTC, July 2024) have affirmed that client-side hashed identifiers remain personal data subject to privacy rules.

**ShadowGate** is a client-side containment SDK deployed as the very first script on a first-party origin. It intercepts browser egress channels, monitors transient user interactions on designated sensitive input fields, detects accidental leakage of observed values (including normalized, encoded, and hashed variants) and deterministic identifiers, and enforces granular egress policies before bytes leave the browser runtime.

---

## 2. Protected Assets

ShadowGate safeguards the following client-side data assets against unauthorized exfiltration:

1. **User Identity & Demographic Data**:
   - Primary Identifiers: Full names, email addresses, phone numbers (`PHONE_IN`).
   - National & Tax Identifiers: Aadhaar numbers (Verhoeff checksum verified), Permanent Account Numbers (`PAN`), Goods and Services Tax Identification Numbers (`GSTIN`).
   - Financial Identifiers: Payment card numbers (`CARD`, Luhn validated), Indian Financial System Codes (`IFSC`), Unified Payments Interface virtual payment addresses (`UPI`).
   - Sensitive Demographics: Date of birth (`DOB`), home/billing addresses (`ADDRESS`).
2. **Confidential Credentials & Health Information**:
   - Plaintext passwords, authentication tokens, and secrets captured during user entry (`PASSWORD`).
   - Healthcare queries, symptom descriptions, and medical record references (`HEALTH`).
3. **Transient Derived Variants**:
   - Client-side SHA-256 / MD5 hashes of raw user inputs.
   - Encoded variants (Base64, URL-encoded, Hex, Leet-speak, strip-delimited tokens).
   - Sanitized strings (lowercase, whitespace-stripped).

---

## 3. Threat Actors & Classification

| Actor                                 | Profile                                                                                      | Trust Level                                 | In-Scope Threat                                                                  |
| ------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------- | -------------------------------------------------------------------------------- |
| **Legitimate Third-Party Scripts**    | Analytics, pixels, replay trackers, CDNs (e.g., Google Analytics, Meta Pixel, Sentry, rrweb) | Semi-Trusted / Untrusted for sensitive data | Over-collection, broad DOM scraping, auto-tagging, client-side hash exfiltration |
| **Site Operators / First-Party Code** | Developers and business owners of the origin host                                            | Fully Trusted                               | Accidental misconfiguration, inadvertent tracking of sensitive forms             |
| **End Users**                         | Consumers typing data into browser inputs                                                    | Data Subjects                               | Inadvertent leakage through form inputs                                          |
| **Malicious Scripts / Attackers**     | Compromised supply chain dependencies, hostile injection                                     | Hostile                                     | Out-of-Scope if loaded before ShadowGate or using native proto bypasses          |
| **Malicious Page Owner**              | Hostile domain operator phishing user data                                                   | Hostile                                     | Out-of-Scope (operator has root control over page execution)                     |

---

## 4. Trust Boundaries & Scope

```
+--------------------------------------------------------------------------+
| Browser Tab / Window (First-Party Origin)                                |
|                                                                          |
|  [ User Input Fields ]  --->  [ ShadowGate SDK (Loaded First) ]          |
|       (Auto-detected or        - Sync Reference Binding                  |
|        Explicitly Registered)  - Transient In-Memory Taint Store         |
|                                - Multi-Pattern Matching (Aho-Corasick)   |
|                                - Deterministic Checksum Recognisers      |
|                                - Per-Destination Policy Engine           |
|                                                                          |
|  [ Third-Party Scripts ]                                                 |
|  (Analytics, Replay, Pixels)                                            |
|            |                                                             |
|            v                                                             |
|  [ Intercepted Outgoing Egress Channels ]                                |
|   - fetch                                                                |
|   - XHR (XMLHttpRequest)                                                 |
|   - sendBeacon (navigator.sendBeacon)                                    |
|   - image (Image/HTMLImageElement pixel requests)                        |
|   - WebSocket (WebSocket.prototype.send)                                 |
|   - forms (HTMLFormElement.prototype.submit / submit events)             |
+------------|-------------------------------------------------------------+
             |
             v [Network Wire]
  [ Destination Endpoints ] (1st-Party API, Ad Pixels, Error Trackers)
```

### In-Scope Paths

- Accidental over-collection by third-party tracking scripts loaded after ShadowGate.
- Scripts capturing and transmitting raw or hashed values from observed sensitive form fields.
- Third-party scripts serializing form values into JSON, URL-encoded query strings, formData, or raw request bodies.
- Pixel-based exfiltration via dynamic `Image` instantiation and `.src` assignments.
- Beacon telemetry via `navigator.sendBeacon`.
- Asynchronous telemetry via `fetch` and `XMLHttpRequest`.
- Real-time streaming egress over `WebSocket.send`.
- Standard form submissions triggered via DOM `submit()` methods or submit events.

### Out-of-Scope Paths & Explicit Limitations

ShadowGate is **NOT** designed or claimed to stop:

1. **Hostile Pre-Execution**: A deliberately malicious script that executed before ShadowGate and cached direct, un-proxied native references to `window.fetch`, `XMLHttpRequest.prototype.open`, etc.
2. **Malicious Page Owners**: A site owner running malicious code. The page owner controls the DOM, memory, and runtime, making defensive containment impossible.
3. **Cross-Origin Iframes**: Network requests initiated within third-party `<iframe>` contexts where cross-origin security boundaries prevent parent script instrumentation.
4. **CSS-Based Exfiltration**: Data leakage through dynamic CSS selectors, background image URLs triggered by `:hover` or value attributes, or font ligatures.
5. **Browser Extensions**: Content scripts or extension background workers with privileged browser-level APIs running outside the page context.
6. **Keyed / Opaque Cryptography**: Keyed HMACs, unknown salts, proprietary byte encodings, client-side encryption (e.g. WebCrypto public key encryption) where ciphertext is indistinguishable from pseudorandom noise.
7. **Operating System & Network Intermediaries**: Compromised DNS, TLS intercepting proxies, hardware keyloggers, or OS malware.

---

## 5. Channel Coverage Matrix

| Channel        | Coverage Level | Mechanism & Verification                                                                                                                                   | Inspectability Guarantee                                                  |
| -------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| **fetch**      | Covered        | Monkey-patched `window.fetch`. Synchronous policy check on URL and headers; synchronous or body-stream inspection.                                         | Inspectable for text, JSON, URL-encoded. Blobs inspectable.               |
| **XHR**        | Covered        | Monkey-patched `XMLHttpRequest.prototype.open` & `send`.                                                                                                   | Inspectable for text, FormData, URL-encoded parameters.                   |
| **sendBeacon** | Covered        | Monkey-patched `navigator.sendBeacon`. Synchronous URL check. Asynchronous payload buffer inspection re-sent via keepalive fetch if modification required. | Inspectable for strings, FormData, and Blobs.                             |
| **image**      | Covered        | Intercepted `Image` constructor, `HTMLImageElement.prototype.src` setter, and `setAttribute('src', ...)`. Synchronously evaluates URL parameters.          | Inspectable for query parameters and URI components.                      |
| **WebSocket**  | Covered        | Intercepted `WebSocket.prototype.send`. Inspects outbound text frames. Drops or closes frames carrying prohibited secrets.                                 | Inspectable for text/JSON frames; binary frames flagged as uninspectable. |
| **forms**      | Covered        | Intercepted `HTMLFormElement.prototype.submit` and `addEventListener('submit')`. Inspects form element values against destination action before release.   | Inspectable for standard input elements.                                  |

---

## 6. Unsupported transports

The following transports cannot be reliably or synchronously inspected within client-side script boundaries without native browser platform APIs or service worker infrastructure, and are explicitly classified as unsupported:

1. **WebRTC Data Channels** (`RTCDataChannel.prototype.send`): Peer-to-peer binary and text protocols bypass standard HTTP egress instrumentation.
2. **EventSource / Server-Sent Events (SSE)**: While primarily an incoming stream, query parameters on connection initialization cannot be modified mid-flight once requested via native constructors without replacing the interface.
3. **Service Worker Fetches**: Background fetches initiated from within dedicated Service Workers or Shared Workers operating outside the window execution context.
4. **Top-Level Navigations** (`window.location.href`, `window.open`): Full page navigations that tear down the current script runtime and transfer state via query strings.
5. **CSS and Font Asset Egress**: Declarative stylesheet requests, `@font-face` downloads, and cursor/background image loads issued directly by the browser CSS rendering engine.
6. **Cross-Origin Iframes**: Embedded third-party iframes hosted on foreign origins.
7. **Ping Attribute**: Hyperlink `<a href="..." ping="...">` beacon pings sent natively by the browser upon click.

> [!IMPORTANT]
> Any egress attempt encountered across an unsupported transport or containing an uninspectable payload structure (such as opaque encrypted binary blobs or WebAssembly memory transfers) **must be reported as `uninspectable: "yes" | "partial" | "no"`** according to strict audit rules, and is **never** reported as safe.

---

## 7. Assumptions, Abuse Cases & Edge Constraints

1. **Strict Synchrony Requirement**:
   - `navigator.sendBeacon` must return a boolean synchronously.
   - Assigning `img.src = '...'` is an immediate synchronous DOM property mutation.
   - Consequently, ShadowGate computes cryptographic hashes of sensitive tokens **asynchronously ahead-of-time** upon field input (debounced by 150 ms) and indexes them in an in-memory Aho-Corasick automaton. Outgoing egress scans then execute as fast, single-pass synchronous string inspections.
2. **Redirect Limitations**:
   - Client-side interceptors cannot observe server-side HTTP 301/302 redirects. If a permitted first-party endpoint issues a 302 redirecting to a hostile third-party tracker with query parameters intact, browser-level script interception cannot intercept the subsequent hop.
3. **No Persistent Raw Storage**:
   - ShadowGate holds zero raw credentials or fingerprints in `localStorage`, `sessionStorage`, `IndexedDB`, or cookies. All taint tracking structures reside in volatile JavaScript memory and terminate with the browsing session.
4. **Fail-Open vs. Fail-Closed Resilience**:
   - When configured with `onError: 'fail-closed'`, any unexpected inspection error aborts the egress transmission to preserve data confidentiality.
   - When configured with `onError: 'fail-open'`, the request is allowed through and logged to prevent breaking critical web functionality.
   - Unknown destination origins strictly follow the configured fallback policy rule (`match: "*"`).
