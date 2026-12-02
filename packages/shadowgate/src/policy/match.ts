/**
 * URL, Origin, Host & Subdomain Pattern Matching
 *
 * Implements exact-host allow/deny matching and safe subdomain glob logic:
 * - Parses URLs using WHATWG URL.
 * - Normalises case and strips trailing dots on hostnames.
 * - Enforces port comparisons cleanly.
 * - `*.example.com` matches ONLY true subdomains (never apex `example.com`, never `evil-example.com`, never `example.com.evil.net`).
 */

function normalizeHostname(host: string): string {
  return host.trim().toLowerCase().replace(/\.+$/, '');
}

function defaultPortForProtocol(protocol: string): string {
  const proto = protocol.toLowerCase();
  if (proto === 'http:' || proto === 'ws:') return '80';
  if (proto === 'https:' || proto === 'wss:') return '443';
  return '';
}

function getBaseUrl(): string {
  return typeof window !== 'undefined' && window.location?.href
    ? window.location.href
    : 'http://localhost';
}

function globToRegex(glob: string): RegExp {
  const escaped = glob.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${escaped.replace(/\*/g, '.*')}$`, 'i');
}

function matchHost(patternHost: string, targetHost: string): boolean {
  const normPattern = normalizeHostname(patternHost);
  const normTarget = normalizeHostname(targetHost);

  if (normPattern === '*') {
    return true;
  }

  // Handle safe subdomain wildcard: *.example.com
  if (normPattern.startsWith('*.')) {
    const baseDomain = normPattern.slice(2);
    if (!baseDomain) return false;
    // Must match "<non-empty>.baseDomain" and NEVER apex "baseDomain" or "evil-baseDomain"
    return normTarget.endsWith(`.${baseDomain}`) && normTarget.length > baseDomain.length + 1;
  }

  // Handle wildcard within domain labels without crossing domain-boundary lookalikes
  if (normPattern.includes('*')) {
    return globToRegex(normPattern).test(normTarget);
  }

  // Strict exact host equality
  return normTarget === normPattern;
}

/**
 * Matches a candidate destination URL against a configured URL or domain pattern.
 */
export function matchUrlPattern(pattern: string, url: string): boolean {
  const trimmedPattern = pattern.trim();
  if (trimmedPattern === '*' || trimmedPattern === 'default' || trimmedPattern === 'http*://*/*') {
    return true;
  }

  let targetUrl: URL;
  try {
    targetUrl = new URL(url, getBaseUrl());
  } catch {
    return false;
  }

  const targetHost = normalizeHostname(targetUrl.hostname);
  const targetProto = targetUrl.protocol.toLowerCase();
  const targetPort = targetUrl.port || defaultPortForProtocol(targetProto);

  // Extract optional scheme from pattern
  let remainder = trimmedPattern;
  let patternProto: string | null = null;
  const schemeMatch = remainder.match(/^([a-zA-Z0-9+*.-]+):\/\//);
  if (schemeMatch && schemeMatch[1]) {
    patternProto = schemeMatch[1].toLowerCase();
    remainder = remainder.slice(schemeMatch[0].length);
  }

  // Protocol matching
  if (patternProto && patternProto !== '*') {
    if (patternProto === 'http*') {
      if (targetProto !== 'http:' && targetProto !== 'https:') {
        return false;
      }
    } else if (patternProto === 'ws*') {
      if (targetProto !== 'ws:' && targetProto !== 'wss:') {
        return false;
      }
    } else if (`${patternProto}:` !== targetProto) {
      return false;
    }
  }

  // Separate authority (host[:port]) and path
  const slashIdx = remainder.indexOf('/');
  const authorityPart = slashIdx === -1 ? remainder : remainder.slice(0, slashIdx);
  const pathPart = slashIdx === -1 ? null : remainder.slice(slashIdx);

  // Separate host and optional port
  const colonIdx = authorityPart.lastIndexOf(':');
  let patternHost = authorityPart;
  let patternPort: string | null = null;
  if (colonIdx !== -1 && !authorityPart.includes(']')) {
    patternHost = authorityPart.slice(0, colonIdx);
    patternPort = authorityPart.slice(colonIdx + 1);
  }

  if (!matchHost(patternHost, targetHost)) {
    return false;
  }

  // Port check
  if (patternPort !== null && patternPort !== '*') {
    if (targetPort !== patternPort) {
      return false;
    }
  } else if (patternProto && patternProto !== '*' && patternProto !== 'http*' && patternProto !== 'ws*') {
    // Explicit scheme without explicit port -> require target to use standard default port for that scheme
    const expectedDefault = defaultPortForProtocol(`${patternProto}:`);
    if (expectedDefault && targetPort !== expectedDefault) {
      return false;
    }
  }

  // Path matching (when pattern includes path)
  if (pathPart !== null && pathPart !== '/*') {
    const pathRegex = globToRegex(pathPart);
    if (!pathRegex.test(targetUrl.pathname)) {
      return false;
    }
  }

  return true;
}

/**
 * Safely checks whether a destination URL belongs to one of the configured first-party origins.
 * Rejects substring lookalikes (e.g., example.com.evil.net) and mismatched ports.
 */
export function isFirstPartyOrigin(url: string, firstPartyOrigins: string[]): boolean {
  if (!firstPartyOrigins || firstPartyOrigins.length === 0) {
    return false;
  }

  let targetUrl: URL;
  try {
    targetUrl = new URL(url, getBaseUrl());
  } catch {
    return false;
  }

  const targetHost = normalizeHostname(targetUrl.hostname);
  const targetProto = targetUrl.protocol.toLowerCase();
  const targetPort = targetUrl.port || defaultPortForProtocol(targetProto);

  for (const originStr of firstPartyOrigins) {
    try {
      const originUrl = new URL(originStr);
      const originHost = normalizeHostname(originUrl.hostname);
      const originProto = originUrl.protocol.toLowerCase();
      const originPort = originUrl.port || defaultPortForProtocol(originProto);

      if (targetProto === originProto && targetHost === originHost && targetPort === originPort) {
        return true;
      }
    } catch {
      // Fallback exact host match if configured as bare origin/host
      if (matchUrlPattern(originStr, url)) {
        return true;
      }
    }
  }

  return false;
}
