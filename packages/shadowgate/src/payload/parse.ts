/**
 * Outbound Payload Parser
 */
export function parseOutgoingPayload(body: unknown): {
  text: string;
  inspectable: 'yes' | 'partial' | 'no';
} {
  if (typeof body === 'string') {
    return { text: body, inspectable: 'yes' };
  }
  if (body instanceof URLSearchParams) {
    return { text: body.toString(), inspectable: 'yes' };
  }
  if (body instanceof FormData) {
    const parts: string[] = [];
    body.forEach((val, key) => {
      if (typeof val === 'string') {
        parts.push(`${key}=${val}`);
      }
    });
    return { text: parts.join('&'), inspectable: 'yes' };
  }
  return { text: '', inspectable: 'no' };
}
