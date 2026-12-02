/**
 * WebSocket Interceptor Module
 */
import { recordInterception, type ChannelWrapper, globalChannelRegistry } from './registry.js';
import { parseOutgoingPayload, sanitizeDestination } from '../payload/parse.js';

let originalWebSocketSend: typeof WebSocket.prototype.send | null = null;
let isWrapped = false;

export function interceptWebSocket(): void {
  const wsGlobal = typeof WebSocket !== 'undefined' ? WebSocket : (typeof window !== 'undefined' ? (window as any).WebSocket : undefined);
  if (!wsGlobal || !wsGlobal.prototype) return;
  if (isWrapped) return;

  originalWebSocketSend = wsGlobal.prototype.send;

  wsGlobal.prototype.send = function (this: WebSocket, data: any) {
    const start = performance.now();
    const destination = this.url || '';
    const cleanDestination = sanitizeDestination(destination);

    let bytes = 0;
    let inspectable: 'yes' | 'partial' | 'no' = 'yes';
    let segments = undefined;

    if (typeof data === 'string') {
      bytes = data.length;
      const parsed = parseOutgoingPayload(data, destination);
      inspectable = parsed.inspectable;
      segments = parsed.segments;
    } else if (data instanceof ArrayBuffer || ArrayBuffer.isView(data)) {
      bytes = data.byteLength;
      inspectable = 'no'; // Binary frames are uninspectable
    } else if (typeof Blob !== 'undefined' && data instanceof Blob) {
      bytes = data.size;
      inspectable = 'no'; // Binary frames are uninspectable
    } else {
      inspectable = 'no';
    }

    const overhead = Math.max(0, performance.now() - start);

    const decision = recordInterception({
      channel: 'websocket',
      destination: cleanDestination,
      rawUrl: destination,
      rawBody: typeof data === 'string' ? data : undefined,
      bytesBefore: bytes,
      bytesAfter: bytes,
      overheadMs: overhead,
      inspectable,
      segments,
    });

    if (decision.action === 'block') {
      // Dropped silently per block semantics for WebSocket.send
      return;
    }

    if (decision.modified && decision.modifiedBody !== undefined) {
      return originalWebSocketSend!.call(this, decision.modifiedBody as any);
    }

    return originalWebSocketSend!.call(this, data);
  };

  isWrapped = true;
}

export function restoreWebSocket(): void {
  const wsGlobal = typeof WebSocket !== 'undefined' ? WebSocket : (typeof window !== 'undefined' ? (window as any).WebSocket : undefined);
  if (!wsGlobal || !wsGlobal.prototype) return;
  if (originalWebSocketSend) {
    wsGlobal.prototype.send = originalWebSocketSend;
    originalWebSocketSend = null;
  }
  isWrapped = false;
}

export const websocketWrapper: ChannelWrapper = {
  channel: 'websocket',
  install: interceptWebSocket,
  uninstall: restoreWebSocket,
  isInstalled: () => isWrapped,
};

globalChannelRegistry.register(websocketWrapper);
