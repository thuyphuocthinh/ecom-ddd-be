import { describe, it, expect } from 'vitest';
import { buildTTL } from './ttl.util.js';

describe('buildTTL', () => {
  it('converts minutes to seconds', () => {
    expect(buildTTL('MINUTE', 5)).toBe(300);
  });

  // TODO: Practice adding unit tests for DAY, HOUR, SECOND, and 0 / negative values
  it.todo('converts DAY to seconds');
  it.todo('converts HOUR to seconds');
  it.todo('converts SECOND to seconds');
});
