export class JsonUtil {
  /** Parses JSON safely without throwing; returns null on empty or malformed input. */
  static safeParse<T>(raw: string | null | undefined): T | null {
    if (!raw) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }
}
