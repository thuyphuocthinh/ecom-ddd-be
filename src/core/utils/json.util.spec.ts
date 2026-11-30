import { describe, it, expect } from 'vitest';
import { JsonUtil } from './json.util.js';

describe('JsonUtil.safeParse', () => {
  it('parses valid JSON strings into typed values', () => {
    expect(
      JsonUtil.safeParse<{ a: number; b: string }>('{"a":1,"b":"ok"}'),
    ).toEqual({
      a: 1,
      b: 'ok',
    });
    expect(JsonUtil.safeParse<number[]>('[1,2,3]')).toEqual([1, 2, 3]);
  });

  it.each([null, undefined, '', '{bad json', 'undefined'])(
    'returns null without throwing for %j',
    (input) => {
      expect(JsonUtil.safeParse(input)).toBeNull();
    },
  );
});
