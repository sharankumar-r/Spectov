import type { Action, Channel } from '../schema.js';
import type { ScannableSegment } from '../payload/parse.js';

export interface InterceptionEvent {
  channel: Channel;
  destination: string;
  rawUrl?: string;
  rawBody?: unknown;
  bytesBefore: number;
  bytesAfter: number;
  overheadMs: number;
  inspectable: 'yes' | 'partial' | 'no';
  segments?: ScannableSegment[];
}

export interface InterceptionDecision {
  action: Action;
  modified: boolean;
  modifiedUrl?: string;
  modifiedBody?: unknown;
  blockResponse?: '204' | 'reject';
}

export type InterceptionHandler = (event: InterceptionEvent) => InterceptionDecision | void;

let activeHandler: InterceptionHandler | null = null;
let enforcementActive = false;

export function setInterceptionHandler(handler: InterceptionHandler | null): void {
  activeHandler = handler;
}

export function setEnforcementActive(active: boolean): void {
  enforcementActive = active;
}

export function isEnforcementActive(): boolean {
  return enforcementActive;
}

export function recordInterception(event: InterceptionEvent): InterceptionDecision {
  if (activeHandler) {
    const res = activeHandler(event);
    if (res) {
      return res;
    }
  }
  return {
    action: 'allow',
    modified: false,
  };
}

export interface ChannelWrapper {
  channel: Channel;
  install: () => void;
  uninstall: () => void;
  isInstalled: () => boolean;
}

export class ChannelRegistry {
  private wrappers: ChannelWrapper[] = [];
  private installedWrappers: ChannelWrapper[] = [];

  public register(wrapper: ChannelWrapper): void {
    this.wrappers.push(wrapper);
  }

  public installAll(): void {
    if (this.installedWrappers.length > 0) {
      // Duplicate-init protection: do not double-wrap
      return;
    }

    const rollbackList: ChannelWrapper[] = [];
    try {
      for (const wrapper of this.wrappers) {
        if (!wrapper.isInstalled()) {
          wrapper.install();
          rollbackList.push(wrapper);
        }
      }
      this.installedWrappers = [...rollbackList];
    } catch (err) {
      // Safe behaviour if init fails part-way: rollback in reverse order
      for (const installed of rollbackList.reverse()) {
        try {
          installed.uninstall();
        } catch {
          // ignore error during rollback
        }
      }
      this.installedWrappers = [];
      throw err;
    }
  }

  public uninstallAll(): void {
    for (const wrapper of this.installedWrappers.reverse()) {
      try {
        wrapper.uninstall();
      } catch {
        // ignore uninstall errors
      }
    }
    this.installedWrappers = [];
  }

  public isInstalled(): boolean {
    return this.installedWrappers.length > 0;
  }
}

export const globalChannelRegistry = new ChannelRegistry();
