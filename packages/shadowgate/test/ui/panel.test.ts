import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ShadowGate } from '../../src/index.js';
import type { ShadowGateConfig } from '../../src/schema.js';
import { computeSha256Hex } from '../../src/taint/encoders.js';

describe('EgressPanel Overlay UI (ui/panel.ts)', () => {
  const panelConfig: ShadowGateConfig = {
    mode: 'enforce',
    panel: true,
    firstPartyOrigins: ['http://127.0.0.1:3000'],
    policies: [
      {
        match: 'http://127.0.0.1:4400/tr*',
        defaultAction: 'redact',
      },
      {
        match: 'http://127.0.0.1:4400/analytics/*',
        defaultAction: 'redact',
      },
      {
        match: '*',
        defaultAction: 'block',
      },
    ],
    transforms: { hashes: true },
    onError: 'fail-closed',
  };

  beforeEach(() => {
    window.fetch = vi.fn().mockResolvedValue(new Response('ok')) as any;
    globalThis.fetch = window.fetch;
    document.body.innerHTML = '';
  });

  afterEach(() => {
    ShadowGate.destroy();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('mounts overlay root when panel: true and unmounts on destroy()', () => {
    ShadowGate.init(panelConfig);
    const panelHost = document.getElementById('shadowgate-panel-root');
    expect(panelHost).not.toBeNull();
    expect((ShadowGate.getStatus() as any).panelMounted).toBe(true);

    ShadowGate.destroy();
    expect(document.getElementById('shadowgate-panel-root')).toBeNull();
  });

  it('displays egress events, redacted preview, sha256 explanation on click, and never leaks raw secret or hash', async () => {
    ShadowGate.init(panelConfig);

    const canaryEmail = 'canary.patient.phase6@example.com';
    const emailHash = await computeSha256Hex(canaryEmail.trim().toLowerCase());
    await ShadowGate.taint(canaryEmail, 'EMAIL');

    // Trigger SHA-256 pixel image egress
    const img = new Image();
    img.src = `http://127.0.0.1:4400/tr?ev=Lead&em=${emailHash}`;

    // Trigger regular analytics fetch egress with raw email
    await window.fetch('http://127.0.0.1:4400/analytics/collect', {
      method: 'POST',
      body: JSON.stringify({ email: canaryEmail }),
    });

    const panelRoot = document.getElementById('shadowgate-panel-root');
    expect(panelRoot).not.toBeNull();

    // Open overlay panel if collapsed
    const toggleBtn = panelRoot!.querySelector('[data-sg-toggle]') as HTMLButtonElement | null;
    if (toggleBtn && toggleBtn.getAttribute('aria-expanded') === 'false') {
      toggleBtn.click();
    }

    const panelText = panelRoot!.textContent ?? '';
    expect(panelText).toContain('image');
    expect(panelText).toContain('fetch');
    expect(panelText).toContain('redact');
    expect(panelText).toContain('[REDACTED:EMAIL]');

    // Assert NO raw canary or SHA-256 hash string ever appears in the panel DOM
    const panelHtml = panelRoot!.innerHTML;
    expect(panelHtml).not.toContain(canaryEmail);
    expect(panelHtml.toLowerCase()).not.toContain(emailHash.toLowerCase());

    // Click the finding with sha256 encoding and check human-readable explanation
    const hashBtn = panelRoot!.querySelector('[data-sg-hash-finding]') as HTMLButtonElement | null;
    expect(hashBtn).not.toBeNull();
    hashBtn!.click();

    expect(panelRoot!.textContent).toContain(
      'this hex string is the SHA-256 of the email you typed',
    );
    expect(panelRoot!.innerHTML).not.toContain(canaryEmail);
    expect(panelRoot!.innerHTML.toLowerCase()).not.toContain(emailHash.toLowerCase());
  });

  it('status tab displays mode, counts, policies, unsupported paths, benchmark notice, and emergency disable switch', async () => {
    ShadowGate.init(panelConfig);
    await window.fetch('http://127.0.0.1:4400/analytics/collect', {
      method: 'POST',
      body: JSON.stringify({ event: 'page_view' }),
    });

    const panelRoot = document.getElementById('shadowgate-panel-root')!;
    const toggleBtn = panelRoot.querySelector('[data-sg-toggle]') as HTMLButtonElement | null;
    if (toggleBtn && toggleBtn.getAttribute('aria-expanded') === 'false') {
      toggleBtn.click();
    }

    // Switch to Status tab
    const statusTab = panelRoot.querySelector('[data-sg-tab="status"]') as HTMLButtonElement | null;
    expect(statusTab).not.toBeNull();
    statusTab!.click();

    const statusText = panelRoot.textContent ?? '';
    expect(statusText).toContain('enforce');
    expect(statusText).toContain('WebRTC');
    expect(statusText).toContain('run pnpm bench');

    // Click emergency disable button
    const disableBtn = panelRoot.querySelector('[data-sg-emergency-toggle]') as HTMLButtonElement | null;
    expect(disableBtn).not.toBeNull();
    disableBtn!.click();

    expect((ShadowGate.getStatus() as any).disabled).toBe(true);
    expect(panelRoot.textContent).toContain('disabled');
  });
});
