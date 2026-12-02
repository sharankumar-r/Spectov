# AI Assistance & Library Disclosure

## Project: ShadowGate (SpectoV National Hackathon 2026)

- **Track**: SNH-WD-03 DataShadow Web
- **Participant**: Solo Entry

### AI Tools & Models Used

During the development of ShadowGate, AI coding assistance was used within the **Antigravity** IDE across sessions utilizing Gemini models (Gemini Flash / Hydrogen series) for:

1. Scaffolding workspace configuration, strict TypeScript interfaces, and boilerplate module layouts.
2. Authoring combinatorial unit tests, `fast-check` property-based tests, and synthetic seeded fixtures (`fixtures/detector.v1.json`, `bench/shadowbench/src/cases.ts`).
3. Assisting with Playwright E2E test scripts, WCAG AA accessibility structure, and documentation formatting (`README.md`, `THREAT_MODEL.md`, `ARCHITECTURE.md`, `DEMO_SCRIPT.md`).

All security algorithms (Aho-Corasick multi-pattern automaton, Dihedral D5 Verhoeff checksum, ISO/IEC 7812 Luhn check, GSTIN Mod-36 checksum), browser channel interception wrappers, policy matching rules, and benchmark calculations were verified deterministically through automated unit, property, and end-to-end collector tests.

### Key Open-Source Libraries Used

| Library | Version | Role |
| :--- | :--- | :--- |
| `zod` | `3.24.2` | Strict schema validation and zero-secret `EgressEvent` construction |
| `react` / `react-dom` | `18.3.1` | CareNow 3-page demo healthcare application UI |
| `rrweb` | `2.3.1` | Session replay recording & `maskInputFn` / `maskTextFn` demo adapter |
| `@sentry/browser` | `11.22.0` | Demo error monitor capturing form context with custom localhost `transport` |
| `@playwright/test` | `1.50.1` | Cross-browser E2E testing and ShadowBench harness (Chromium & Firefox) |
| `@axe-core/playwright` | `4.10.1` | Automated WCAG AA accessibility verification |
| `vitest` / `happy-dom` | `3.0.5` / `16.8.1` | Fast unit, DOM, and property test execution |
| `fast-check` | `3.23.2` | Property-based testing for Verhoeff, Luhn, Aho-Corasick, serializers, and redaction |
| `express` / `cors` / `ws` | `4.21.2` / `2.8.5` / `8.18.0` | Local mock HTTP + WebSocket collector server |
| `tsup` / `vite` / `typescript` / `tsx` | `8.3.6` / `6.1.0` / `5.7.3` / `4.19.2` | ESM/IIFE bundling, demo dev server, strict compilation |
