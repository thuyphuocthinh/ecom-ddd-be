export class CookieUtil {
  /** Extracts a single named cookie value from an HTTP `Cookie` header without throwing on malformed encoding. */
  static get(
    cookieHeader: string | undefined,
    name: string,
  ): string | undefined {
    if (!cookieHeader || !name) return undefined;
    const prefix = `${name}=`;
    for (const part of cookieHeader.split(';')) {
      const trimmed = part.trim();
      if (!trimmed.startsWith(prefix)) continue;
      const raw = trimmed.slice(prefix.length);
      try {
        return decodeURIComponent(raw);
      } catch {
        return raw;
      }
    }
    return undefined;
  }
}
