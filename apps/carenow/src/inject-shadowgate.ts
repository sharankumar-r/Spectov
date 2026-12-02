import { ShadowGate } from '@shadowgate/sdk';
import { CARENOW_SHADOWGATE_CONFIG } from './shadowgate-config.js';

// Expose global reference for automated browser verification on blank.html
(window as any).ShadowGate = ShadowGate;

// 3-line SDK integration on CareNow app pages (respects ?shadowgate=off query toggle)
const isDemoApp = !window.location.pathname.endsWith('blank.html');
const isTurnedOff = new URLSearchParams(window.location.search).get('shadowgate') === 'off';
if (isDemoApp && !isTurnedOff) {
  ShadowGate.init(CARENOW_SHADOWGATE_CONFIG);
}
