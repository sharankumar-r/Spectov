/**
 * URL and Origin wildcard pattern matching.
 */
export function matchUrlPattern(pattern: string, url: string): boolean {
  if (pattern === '*' || pattern === 'default') {
    return true;
  }

  // Escape special regex characters except '*'
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  const regexPattern = `^${escaped.replace(/\*/g, '.*')}$`;
  const regex = new RegExp(regexPattern, 'i');
  return regex.test(url);
}
