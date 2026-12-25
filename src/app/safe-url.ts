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

/** The error itself, or its text with every address cleaned: the browser repeats a refused address in its message. */
export function safeError(error: unknown): unknown {
  const text = String(error);
  const safe = text.replace(/https?:\/\/[^\s'"]+/gi, safeUrl);
  return safe === text ? error : safe;
}
