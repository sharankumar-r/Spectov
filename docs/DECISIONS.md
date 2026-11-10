# Architecture Decision Records (ADRs)

## ADR-0001: Monorepo Structure and Tooling

- **Status**: Accepted
- **Context**: ShadowGate requires an SDK package, a mock collector server for testing, an end-to-end demo app, and benchmark suites.
- **Decision**: Use `pnpm` workspaces with pinned dependencies, strict TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`), `tsup` for bundling ESM and IIFE distribution (`shadowgate.iife.js`), `vitest` with `happy-dom` for fast unit tests, and `playwright` for multi-channel egress verification.
- **Consequences**: Fast local iterations, reproducible builds across CI, and strict type safety across all components.

---

## ADR-0002: Zero-Secret Schema by Construction

- **Status**: Accepted
- **Context**: Audit logs, egress events, and privacy receipts must never inadvertently retain or leak raw personal data or sensitive tokens.
- **Decision**: Define the `EgressEvent` data model without any property or slot for raw payload snippets or discovered secret values. Findings records include only `{ type, via, encoding, location, confidence }`. Serializers and ledger entries are structurally incapable of carrying raw user input.
- **Consequences**: Even if an audit event or receipt is serialized to disk or rendered in an open UI panel, raw credentials and PII cannot be extracted.

---

## ADR-0003: Synchronous Interception with Ahead-of-Time Hashing

- **Status**: Accepted
- **Context**: Several browser egress APIs are strictly synchronous. `navigator.sendBeacon` must return a boolean immediately, and setting `img.src = '...'` or calling `WebSocket.send()` executes synchronously. However, computing cryptographic digests (e.g. SHA-256) via WebCrypto `subtle.digest` is asynchronous.
- **Decision**: Calculate cryptographic hashes asynchronously during the **taint capture** phase (debounced by 150 ms upon input/change events in observed fields) and store them in an in-memory `AhoCorasick` multi-pattern string automaton. Outgoing network intercepts then perform synchronous, single-pass string searches over payload buffers.
- **Consequences**: Interceptors execute within sub-millisecond budgets without breaking synchronous browser contract invariants.

---

## ADR-0004: Clean Lifecycle and Native Reference Restoration

- **Status**: Accepted
- **Context**: ShadowGate must be safely removable and testable without polluting global state across test runs or dynamic page lifecycles.
- **Decision**: When `ShadowGate.init()` proxies browser APIs (`window.fetch`, `XMLHttpRequest.prototype.open`, `navigator.sendBeacon`, etc.), it retains the untouched native references in private closure state. Calling `ShadowGate.destroy()` restores every native function and prototype descriptor to its original reference and tears down all event listeners.
- **Consequences**: Enables deterministic unit and integration testing; ensures no permanent pollution of the host environment.

---

## ADR-0005: Fallback Policy Enforcement & Uninspectable Handling

- **Status**: Accepted
- **Context**: Outgoing egress may target unlisted or unknown third-party domains. Payloads may also arrive in unparseable or encrypted formats.
- **Decision**:
  1. The SDK configuration schema mandates a fallback policy (e.g., `match: "*"`). Any config missing a fallback rule is rejected at validation time.
  2. Unknown destination endpoints strictly evaluate against this fallback rule.
  3. Transports or payloads that cannot be inspected (e.g., binary blobs, opaque streams) must be explicitly flagged as `inspectable: "no"` or `"partial"` and handled according to `onUninspectable` policy (`allow`, `block`, `log_only`), never marked as safe.
- **Consequences**: Eliminates silent bypasses of unclassified traffic.

---

## ADR-0006: Ephemeral In-Memory Storage Only

- **Status**: Accepted
- **Context**: Preserving taint data across page reloads or tabs could allow cross-context tracking or disk-based data remnants.
- **Decision**: Taint stores, pattern automata, and audit ledgers exist purely in volatile JavaScript heap memory with configurable TTL (`fingerprintTtlMs`) and capacity ceilings (`maxFingerprints`). Zero storage is allocated in `localStorage`, `sessionStorage`, `IndexedDB`, or cookies.
- **Consequences**: Closes persistent side-channel vulnerabilities; transient data disappears immediately upon tab closing or session termination.
