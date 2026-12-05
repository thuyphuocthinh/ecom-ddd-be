import { describe, expect, it } from 'vitest';
import { normalizeDeviceId } from './device-id.policy.js';

describe('normalizeDeviceId (AC-15)', () => {
  it('accepts a valid trimmed UUID v4 and min/max length identifiers (16-64 chars)', () => {
    const uuid = '550e8400-e29b-41d4-a716-446655440000';
    expect(normalizeDeviceId(`  ${uuid}  `)).toBe(uuid);
    expect(normalizeDeviceId('a'.repeat(16))).toBe('a'.repeat(16));
    expect(normalizeDeviceId('A9_-'.repeat(16))).toBe('A9_-'.repeat(16));
  });

  it('collapses out-of-range lengths (<16 or >64) to undefined', () => {
    expect(normalizeDeviceId('a'.repeat(15))).toBeUndefined();
    expect(normalizeDeviceId('a'.repeat(65))).toBeUndefined();
    expect(normalizeDeviceId('')).toBeUndefined();
    expect(normalizeDeviceId('   ')).toBeUndefined();
  });

  it('rejects non-strings and identifiers with disallowed or injection characters', () => {
    expect(normalizeDeviceId(undefined)).toBeUndefined();
    expect(normalizeDeviceId(null)).toBeUndefined();
    expect(normalizeDeviceId(1234567890123456)).toBeUndefined();
    expect(normalizeDeviceId('invalid device with spaces')).toBeUndefined();
    expect(normalizeDeviceId('<script>alert(1)</script>')).toBeUndefined();
    expect(normalizeDeviceId('abc$defghijklmnopq')).toBeUndefined();
  });
});
