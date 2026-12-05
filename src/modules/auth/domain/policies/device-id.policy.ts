const DEVICE_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

/**
 * Validates client-supplied device identifier from auth headers, cookies, or OAuth state.
 * Untrusted or malformed input collapses to undefined so storage/queries only see safe IDs.
 */
export function normalizeDeviceId(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return DEVICE_ID_PATTERN.test(trimmed) ? trimmed : undefined;
}
