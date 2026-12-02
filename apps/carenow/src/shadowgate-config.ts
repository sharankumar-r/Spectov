import type { ShadowGateConfig } from '@shadowgate/sdk';

export const CARENOW_SHADOWGATE_CONFIG: ShadowGateConfig = {
  mode: 'enforce',
  panel: true,
  firstPartyOrigins: ['http://127.0.0.1:3000', 'http://localhost:3000'],
  policies: [
    {
      // Ad pixel STUB: strip hashes in URL query parameters before pixel fires
      match: 'http://127.0.0.1:4400/tr*',
      defaultAction: 'redact',
    },
    {
      // Analytics: permit clean page views while redacting personal & health fields
      match: 'http://127.0.0.1:4400/analytics/*',
      defaultAction: 'redact',
    },
    {
      // Session replay fallback protection
      match: 'http://127.0.0.1:4400/replay*',
      defaultAction: 'redact',
    },
    {
      // Sentry error context sanitization
      match: 'http://127.0.0.1:4400/sentry/*',
      defaultAction: 'redact',
    },
    {
      // Required catch-all fallback policy
      match: '*',
      defaultAction: 'block',
      onUninspectable: 'block',
      onError: 'fail-closed',
    },
  ],
  transforms: {
    hashes: true,
  },
  minConfidence: 0.7,
  lowConfidenceAction: 'log_only',
  onError: 'fail-closed',
};
