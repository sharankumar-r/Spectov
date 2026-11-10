# ShadowGate Architecture Specification

## 1. System Overview

ShadowGate is an in-browser data minimisation and egress control engine designed to prevent accidental leakage of sensitive customer data to third-party SDKs, marketing trackers, analytics engines, session replay tools, and error monitors.

ShadowGate operates entirely on the client side:

- **Zero Raw Data Persistence**: No raw secrets, hashed identifiers, or fingerprints are ever written to `localStorage`, `sessionStorage`, `IndexedDB`, or cookies.
- **Zero Off-Device Classification**: No payloads, snippets, or token values are transmitted to any remote server or AI API for inspection. Classification and detection occur locally via fast deterministic automata, checksum algorithms, and optional local Web Worker embeddings.
- **Synchronous Fast Path**: Egress scanning completes in microsecond latencies via ahead-of-time token compilation and single-pass multi-pattern searching.

---

## 2. Architecture & Subsystems Flow

```mermaid
flowchart TD
    subgraph Browser ["Browser Runtime (First-Party Origin)"]
        subgraph InputLayer ["1. Field Observation Layer"]
            Inputs["Sensitive DOM Inputs (Email, Tel, Password, Custom)"] -->|Debounced 150ms| Observer["Field Observer (MutationObserver & Input Listeners)"]
            Observer -->|Raw Value| Normalizer["Variant Generator (Transforms, Encoders, Hashes)"]
        end

        subgraph TaintSubsystem ["2. Taint & Pattern Store"]
            Normalizer -->|Transient Tokens & Hashes| AhoCorasick["Aho-Corasick Automaton (Volatile Memory)"]
        end

        subgraph InterceptionLayer ["3. Egress Interception Core"]
            OutFetch["window.fetch"]
            OutXHR["XMLHttpRequest"]
            OutBeacon["navigator.sendBeacon"]
            OutImg["Image.src / HTMLImageElement"]
            OutWS["WebSocket.send"]
            OutForm["HTMLFormElement.submit"]
        end

        subgraph PayloadInspector ["4. Payload Inspector & Classification"]
            InterceptionLayer -->|Outbound Target & Payload| ParsePayload["Payload Parser (JSON, URL Encoded, Query Params, Form Data)"]
            ParsePayload --> SyncScan{"Single-Pass Multi-Match"}
            SyncScan -->|Lookup| AhoCorasick
            SyncScan -->|Run Checksums| Deterministic["Deterministic Recognisers (Verhoeff, Luhn, GSTIN, Email, Phone)"]
            SyncScan -.->|Optional Async| WorkerNER["Local Web Worker NER (Transformers)"]
        end

        subgraph PolicyEngine ["5. Policy Engine & Transform"]
            SyncScan -->|Findings & Destination| PolicyEval["Policy Matcher (Origins & Patterns)"]
            PolicyEval --> Decision{"Policy Action"}
            Decision -->|allow| DirectSend["Permit Unmodified Egress"]
            Decision -->|redact| RedactTransform["Redact Sensitive Substrings"]
            Decision -->|generalise| GeneraliseTransform["Generalise (Mask, Truncate, Coarsen)"]
            Decision -->|drop| DropPayload["Drop Request Silently (204 No Content)"]
            Decision -->|block| BlockPayload["Throw Network Error"]
            Decision -->|log_only| DirectSend
        end

        subgraph LedgerSubsystem ["6. Audit Ledger & Privacy UI"]
            PolicyEval -->|Redacted Audit Event| AuditLedger["In-Memory Audit Ledger (Zero Secrets by Construction)"]
            AuditLedger --> LivePanel["Live Egress Inspector Panel (ShadowGate Panel)"]
            AuditLedger --> PrivacyReceipt["User-Facing Privacy Receipt"]
        end
    end

    subgraph ExternalDestinations ["Destination Endpoints"]
        RedactTransform --> NetWire["Target Server / Mock Collector (Port 4400)"]
        GeneraliseTransform --> NetWire
        DirectSend --> NetWire
    end
```

---

## 3. Subsystem Breakdown

### 3.1 Field Observer (`src/taint/capture.ts`)

- Monitors DOM input fields that match auto-detection criteria (e.g., `type="email"`, `type="password"`, `type="tel"`, `autocomplete="cc-number"`, known name/id/placeholder patterns) or site-registered selectors.
- Attached event listeners (`input`, `change`) debounce captures by 150 ms to avoid performance hitches during typing.
- Values captured are immediately forwarded to the variant generator and never stored in raw form in audit logs.

### 3.2 Taint Store & Encoders (`src/taint/`)

- Generates transient search variants for each captured token:
  - Exact token, lowercase, stripped whitespace/dashes.
  - URL-encoded and Base64-encoded strings.
  - MD5 and SHA-256 cryptographic digests computed asynchronously upon capture.
- Builds and updates a volatile in-memory `AhoCorasick` double-array search automaton for $O(N)$ string scanning over outgoing payloads.
- Enforces time-to-live (`fingerprintTtlMs`) and capacity eviction (`maxFingerprints`).

### 3.3 Egress Interceptors (`src/intercept/`)

- Proxies native browser egress gateways:
  - `fetch`: Wraps `window.fetch`. Synchronously assesses destination origin and URL parameters; scans body streams.
  - `xhr`: Wraps `XMLHttpRequest.prototype.open` and `send`.
  - `beacon`: Wraps `navigator.sendBeacon`. Synchronous URL scanning. If body modification is needed, returns `true`, sanitizes asynchronously, and re-sends via keepalive fetch.
  - `image`: Intercepts `Image` instance creation and `HTMLImageElement.prototype.src` property descriptors.
  - `websocket`: Intercepts `WebSocket.prototype.send` for text and JSON frames.
  - `form`: Intercepts `HTMLFormElement.prototype.submit` and form submission events.
- All interceptors preserve original prototype chains and support clean unbinding via `ShadowGate.destroy()`.

### 3.4 Payload Inspector & Recognisers (`src/payload/`, `src/detect/`)

- Normalizes and parses incoming payload formats: query parameters, JSON trees, `application/x-www-form-urlencoded`, `multipart/form-data`, and raw strings.
- Runs deterministic algorithmic recognisers:
  - **Aadhaar**: 12-digit Indian national identity with Verhoeff checksum algorithm validation.
  - **Payment Cards**: 13 to 19-digit credit/debit numbers validated with the Luhn checksum algorithm.
  - **PAN**: Permanent Account Number regex format `[A-Z]{5}[0-9]{4}[A-Z]`.
  - **GSTIN**: 15-character Goods and Services Tax Identification Number with modulus checksum.
  - **IFSC / UPI / DOB / Email / Phone**: Validated structural identifiers.
- Optional Web Worker NER: Offloads natural language entity detection (names, addresses, health symptoms) to an isolated Web Worker running local `@huggingface/transformers` without blocking the main browser thread.

### 3.5 Policy Engine (`src/policy/`)

- Matches destination URLs against user-configured origin patterns (e.g., `*.google-analytics.com`, `connect.facebook.net`, `*.sentry.io`, fallback `*`).
- Determines the target action: `allow`, `redact`, `generalise`, `drop`, `block`, `log_only`.
- Supports per-type overrides (e.g., allow `EMAIL` to first-party endpoints, but `redact` or `drop` for third-party trackers).
- Enforces fail-open or fail-closed handling based on configuration when uninspectable content or evaluation errors occur.

### 3.6 Ledger & Privacy Receipt (`src/ledger/`)

- Records structured `EgressEvent` audit records in an in-memory ring buffer.
- **Zero-Secret Invariant**: The schema for `EgressEvent` contains fields for event metadata, destination, findings summary (type, location, confidence, encoding), byte counts, and execution overhead—**it contains zero fields for raw payload snippets or discovered secret values**.

### 3.7 UI Components (`src/ui/`)

- **Live Egress Panel**: Floating developer HUD showing real-time telemetry events, blocked transmissions, redacted bytes, and destination classifications.
- **Privacy Receipt**: Customer-accessible summary showing how their personal data was safeguarded during their browsing session without exposing sensitive tokens.

### 3.8 Mock Collector & Demo Harness (`apps/collector`, `apps/carenow`)

- `apps/collector`: Lightweight Node.js Express server on port 4400 accepting arbitrary HTTP methods, paths, and content types, logging incoming bytes to memory and `collector.jsonl` for verification.
- `apps/carenow`: Real-world healthcare demo application simulating user registration, appointment booking, and third-party tracking scripts.
