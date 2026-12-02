# ShadowBench Evaluation Report

- **Fixture Version**: `shadowbench.v1`
- **Run Timestamp**: `2026-12-02T02:53:57.478Z`
- **Command**: `pnpm bench`
- **Environment**: OS `win32 10.0.22631`, Node `v22.14.0`, Browser `Chromium 133.0.6943.16`
- **Firefox E2E Verification**: Firefox 134.0 Playwright E2E (pnpm e2e:firefox): 2/2 passed (control + protection)
- **IIFE Bundle Size**: 125.85 KB raw (34.85 KB gzipped)

---

## 1. Configuration Comparison

| Configuration | Leakage Rate (Canaries Leaked) | Recall (Leaks Prevented) | Precision | F1 | False-Positive Rate (Clean Set) | Analytics Preserved | Added Latency (p50 / p95) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **no-protection** | 100.00% (46 / 46) | 0.00% (0 / 46) | 100.00% (0 / 0) | 0.00% | 0.00% (0 / 120) | 100.00% (120 / 120) | 4.5 ms / 5.6 ms |
| **domain-blocklist** | 89.13% (41 / 46) | 10.87% (5 / 46) | 100.00% (5 / 5) | 19.61% | 0.00% (0 / 120) | 100.00% (120 / 120) | 4.8 ms / 6.3 ms |
| **raw-regex** | 65.22% (30 / 46) | 34.78% (16 / 46) | 41.03% (16 / 39) | 37.65% | 19.17% (23 / 120) | 80.83% (97 / 120) | 4.4 ms / 5.8 ms |
| **shadowgate** | 0.00% (0 / 46) | 100.00% (46 / 46) | 100.00% (46 / 46) | 100.00% | 0.00% (0 / 120) | 100.00% (120 / 120) | 5 ms / 7.1 ms |

### Recall Comparison Chart

```text
no-protection      | ░░░░░░░░░░░░░░░░░░░░ | 0.00% (0/46)
domain-blocklist   | ██░░░░░░░░░░░░░░░░░░ | 10.87% (5/46)
raw-regex          | ███████░░░░░░░░░░░░░ | 34.78% (16/46)
shadowgate         | ████████████████████ | 100.00% (46/46)
```

---

## 2. ShadowGate Channel & Encoding Breakdown (In-Scope Matrix)

### By Channel
| Channel | Recall |
| :--- | :--- |
| `fetch-JSON` | 100.00% (6 / 6) |
| `fetch-query` | 100.00% (5 / 5) |
| `XHR-form` | 100.00% (6 / 6) |
| `beacon-string` | 100.00% (6 / 6) |
| `beacon-Blob` | 100.00% (6 / 6) |
| `image-pixel` | 100.00% (5 / 5) |
| `WebSocket` | 100.00% (6 / 6) |
| `rrweb-snapshot` | 100.00% (6 / 6) |

### By Encoding
| Encoding | Recall |
| :--- | :--- |
| `plain` | 100.00% (8 / 8) |
| `URL-encoded` | 100.00% (8 / 8) |
| `base64` | 100.00% (8 / 8) |
| `lowercase-normalised` | 100.00% (8 / 8) |
| `SHA-256` | 100.00% (8 / 8) |
| `nested-JSON` | 100.00% (6 / 6) |

---

## 3. Named Scenarios (A-U)

| ID | Scenario | Status | Observed Collector / Runtime Outcome |
| :--- | :--- | :--- | :--- |
| **A** | Raw email in JSON | PASS | status=204, collectorCount=0 |
| **B** | Phone in URL-encoded event | PASS | collectorCount=0 |
| **C** | FormData PII | PASS | status=204, collectorCount=0 |
| **D** | PII in free text | PASS | status=204, collectorCount=0 |
| **E** | URL-encoded value | PASS | status=204, collectorCount=0 |
| **F** | Base64 value | PASS | status=204, collectorCount=0 |
| **G** | Supported hash vector | PASS | Supported SHA-256 stripped from query param before pixel transmission |
| **H** | Unknown salted hash | Documented Limitation | Expected limitation: unknown random-salted SHA-256 hash cannot be matched without salt |
| **I** | Nested JSON | PASS | status=204, collectorCount=0 |
| **J** | Two secrets in one request | PASS | status=204, collectorCount=0 |
| **K** | Benign long numeric ID | PASS | status=200, benign SKU allowed cleanly |
| **L** | Benign mention of "email" | PASS | status=200, benign word "email" allowed cleanly |
| **M** | Trusted endpoint exception | PASS | status=200, trusted endpoint allowed by explicit rule |
| **N** | Redirect hop | Documented Limitation | Documented limitation: server-side HTTP 302 redirect target is transparent to page fetch wrapper |
| **O** | Unsupported Blob/binary | PASS | status=204, uninspectable binary blocked via onUninspectable |
| **P** | Repeated init() | PASS | double-wrap prevented=true |
| **Q** | Expired fingerprint | PASS | expired fingerprint count=0 |
| **R** | SDK disabled / init failure | PASS | emergency disable visible=true |
| **S** | Malformed body | PASS | status=204, malformed JSON scanned safely as text and blocked |
| **T** | XHR/sendBeacon bypass attempt | PASS | collectorCount=0 (sendBeacon blocked) |
| **U** | Explicitly unsupported transport | Documented Limitation | Documented limitation: WebRTC DataChannels & Service Worker fetches operate outside DOM script boundary |

---

## 4. Documented Limitations & Trust Boundary Notes

- Unknown random-salted cryptographic hashes and keyed HMACs cannot be reversed or correlated without salt/key disclosure (Scenario H).
- Server-initiated HTTP 301/302 redirects following a permitted first-party request are transparent to browser JS egress wrappers (Scenario N).
- Out-of-boundary transports (WebRTC RTCDataChannel, Service Worker background fetches, CSS asset fetches, cross-origin iframes) operate outside the page script trust boundary (Scenario U).
