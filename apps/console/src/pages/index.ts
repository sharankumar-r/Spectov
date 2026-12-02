import type { ComponentType } from 'react';
import { CommandCentre } from './CommandCentre.js';
import { LiveEgress } from './LiveEgress.js';
import { TaintExplorer } from './TaintExplorer.js';
import { Destinations } from './Destinations.js';
import { Ledger } from './Ledger.js';
import { Policies } from './Policies.js';
import { Detection } from './Detection.js';
import { Configuration } from './Configuration.js';
import { ShadowBench } from './ShadowBench.js';
import { Scenarios } from './Scenarios.js';
import { Reports, Documentation } from './Files.js';
import { SdkIntegration } from './SdkIntegration.js';
import { Settings } from './Settings.js';

export type PageProps = { params: URLSearchParams };

/** Route path -> page. Every entry in the sidebar must resolve here. */
export const PAGES: Record<string, ComponentType<PageProps>> = {
  overview: CommandCentre,
  egress: LiveEgress,
  taint: TaintExplorer,
  destinations: Destinations,
  ledger: Ledger,
  policies: Policies,
  detection: Detection,
  configuration: Configuration,
  bench: ShadowBench,
  scenarios: Scenarios,
  reports: Reports,
  sdk: SdkIntegration,
  docs: Documentation,
  settings: Settings,
};
