/**
 * Image Pixel Interceptor Module
 */
import {
  recordInterception,
  type ChannelWrapper,
  type InterceptionDecision,
  globalChannelRegistry,
} from './registry.js';
import { parseOutgoingPayload, sanitizeDestination } from '../payload/parse.js';

let originalSrcDescriptor: PropertyDescriptor | undefined;
let originalSetAttribute: typeof HTMLImageElement.prototype.setAttribute | null = null;
let originalImage: typeof window.Image | null = null;
let isWrapped = false;
let isSettingSrc = false;

function recordImageEgress(url: string): InterceptionDecision {
  const start = performance.now();
  const cleanDestination = sanitizeDestination(url);
  const parsed = parseOutgoingPayload(null, url);
  const overhead = Math.max(0, performance.now() - start);

  return recordInterception({
    channel: 'image',
    destination: cleanDestination,
    rawUrl: url,
    bytesBefore: url ? url.length : 0,
    bytesAfter: url ? url.length : 0,
    overheadMs: overhead,
    inspectable: parsed.inspectable,
    segments: parsed.segments,
  });
}

function triggerBlockedImageError(img: HTMLImageElement): void {
  setTimeout(() => {
    try {
      img.dispatchEvent(new Event('error'));
    } catch {
      // Ignore event dispatch failures
    }
  }, 0);
}

export function interceptImage(): void {
  if (typeof window === 'undefined' || typeof HTMLImageElement === 'undefined') return;
  if (isWrapped) return;

  originalSrcDescriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
  originalSetAttribute = HTMLImageElement.prototype.setAttribute;
  originalImage = window.Image;

  // 1. Intercept HTMLImageElement.prototype.src
  Object.defineProperty(HTMLImageElement.prototype, 'src', {
    get(this: HTMLImageElement) {
      if (originalSrcDescriptor?.get) {
        return originalSrcDescriptor.get.call(this);
      }
      return this.getAttribute('src') || '';
    },
    set(this: HTMLImageElement, value: string) {
      if (isSettingSrc) {
        if (originalSrcDescriptor?.set) {
          return originalSrcDescriptor.set.call(this, value);
        }
        return this.setAttribute('src', value);
      }

      isSettingSrc = true;
      try {
        const decision = recordImageEgress(value);
        if (decision.action === 'block') {
          triggerBlockedImageError(this);
          return;
        }
        const nextUrl = decision.modified && decision.modifiedUrl !== undefined ? decision.modifiedUrl : value;
        if (originalSrcDescriptor?.set) {
          return originalSrcDescriptor.set.call(this, nextUrl);
        }
        return this.setAttribute('src', nextUrl);
      } finally {
        isSettingSrc = false;
      }
    },
    configurable: true,
    enumerable: true,
  });

  // 2. Intercept HTMLImageElement.prototype.setAttribute('src', ...)
  HTMLImageElement.prototype.setAttribute = function (
    this: HTMLImageElement,
    name: string,
    value: string,
  ) {
    if (name.toLowerCase() === 'src' && !isSettingSrc) {
      const decision = recordImageEgress(value);
      if (decision.action === 'block') {
        triggerBlockedImageError(this);
        return;
      }
      const nextUrl = decision.modified && decision.modifiedUrl !== undefined ? decision.modifiedUrl : value;
      return originalSetAttribute!.call(this, name, nextUrl);
    }
    return originalSetAttribute!.call(this, name, value);
  };

  // 3. Intercept window.Image constructor
  const WrappedImage = function (this: any, width?: number, height?: number) {
    const img = new (originalImage as any)(width, height);
    return img;
  } as unknown as typeof Image;
  WrappedImage.prototype = originalImage.prototype;
  window.Image = WrappedImage;

  isWrapped = true;
}

export function restoreImage(): void {
  if (typeof window === 'undefined' || typeof HTMLImageElement === 'undefined') return;
  if (originalSrcDescriptor) {
    Object.defineProperty(HTMLImageElement.prototype, 'src', originalSrcDescriptor);
    originalSrcDescriptor = undefined;
  }
  if (originalSetAttribute) {
    HTMLImageElement.prototype.setAttribute = originalSetAttribute;
    originalSetAttribute = null;
  }
  if (originalImage) {
    window.Image = originalImage;
    originalImage = null;
  }
  isWrapped = false;
}

export const imageWrapper: ChannelWrapper = {
  channel: 'image',
  install: interceptImage,
  uninstall: restoreImage,
  isInstalled: () => isWrapped,
};

globalChannelRegistry.register(imageWrapper);
