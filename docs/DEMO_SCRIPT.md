# ShadowGate Demonstration Script

## Overview

This walkthrough script guides evaluators through the CareNow healthcare demonstration app (`apps/carenow`), showcasing how ShadowGate intercepts and minimizes sensitive data leakage in real time.

---

## Step-by-Step Walkthrough

### 1. Launch Environment

Run the unified verification and development servers:

```bash
pnpm install
pnpm build
pnpm --filter @shadowgate/collector start # Runs mock collector on http://localhost:4400
pnpm --filter @shadowgate/carenow dev    # Runs CareNow demo app on http://localhost:3000
```

### 2. Form Input and Taint Registration

1. Navigate to `http://localhost:3000`.
2. Inspect the patient appointment booking form.
3. Observe fields auto-detected as sensitive:
   - Full Name (`type="text"`, name="fullname")
   - Email (`type="email"`)
   - Phone (`type="tel"`)
   - Aadhaar Number (`name="aadhaar"`)
4. Notice in Developer Console: ShadowGate indexes transient variants and SHA-256 digests in volatile memory without persisting anything to disk or `localStorage`.

### 3. Third-Party Tracker Simulation

1. The CareNow demo page embeds simulated third-party analytics (Google Analytics simulation, Meta Pixel simulation with client-side SHA-256 hashing, and rrweb session replay).
2. As the user completes the form, the simulated tracker attempts to send form data via `navigator.sendBeacon` and `fetch` to `http://localhost:4400/collect`.

### 4. Policy Enforcement in Action

1. Open the floating **ShadowGate Live Panel** in the bottom-right corner.
2. Watch outbound requests intercepted in real time:
   - Request to `analytics.example.com` carrying raw email is **redacted** to `[REDACTED_EMAIL]`.
   - Ad pixel sending SHA-256 hash of the phone number is detected via the Aho-Corasick automaton and **blocked**.
   - Legitimate first-party API call to `/api/patient/submit` is **allowed**.

### 5. Privacy Receipt Inspection

1. Click "Generate Privacy Receipt".
2. Review the structured summary showing:
   - Total egress attempts intercepted.
   - Identified data types protected.
   - Zero raw secrets or personal tokens displayed or retained.
