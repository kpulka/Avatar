/**
 * An address of the visitor's own service may carry a password or a token. Whatever is shown or written to the
 * console goes through here first. No imports: features and the user interface both use it.
 */

/** The address without user, password, query and fragment; empty when it is not an http(s) address. */
export function safeUrl(address: string): string {
  try {
    const url = new URL(address.trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
  } catch {
    return '';
  }
}

/**
 * What may be written about a foreign error: its HTTP status or its name. Its text never: the browser repeats a refused
 * address in it, and no pattern finds every password in there.
 */
export function errorKind(error: unknown): string {
  if (!(error instanceof Error || error instanceof DOMException)) return 'unknown error';
  const status = /^(?:A2F: )?HTTP (\d{3})\b/.exec(error.message)?.[1]; // our own two ways to say it
  return status ? `HTTP ${status}` : error.name;
}
