// Must be the first import: it captures the native fetch before ShadowGate wraps it.
import { getActiveConfig, startConsoleLink, syncConfig } from './console-link.js';
import { ShadowGate } from '@shadowgate/sdk';

// Expose global reference for automated browser verification on blank.html
(window as any).ShadowGate = ShadowGate;

// SDK integration on CareNow app pages (respects ?shadowgate=off query toggle)
const isDemoApp = !window.location.pathname.endsWith('blank.html');
const isTurnedOff = new URLSearchParams(window.location.search).get('shadowgate') === 'off';
if (isDemoApp) {
  // Protect immediately with the built-in config; then adopt a console-published config if one exists.
  if (!isTurnedOff) ShadowGate.init(getActiveConfig());
  void syncConfig().then((changed) => {
    const st = ShadowGate.getStatus() as { initialized?: boolean };
    if (changed && st.initialized) {
      ShadowGate.destroy();
      ShadowGate.init(getActiveConfig());
    }
  });
  startConsoleLink();
}
