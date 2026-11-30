import { describe, it, expect } from 'vitest';
import { CookieUtil } from './cookie.util.js';

describe('CookieUtil.get', () => {
  it('reads a named cookie and URL-decodes its value', () => {
    const header = 'other=1; oauth_tx=abc%3D123; theme=dark';
    expect(CookieUtil.get(header, 'oauth_tx')).toBe('abc=123');
    expect(CookieUtil.get(header, 'theme')).toBe('dark');
  });

  it('returns raw value when percent encoding is malformed without throwing', () => {
    expect(CookieUtil.get('oauth_tx=%E0%A4%A', 'oauth_tx')).toBe('%E0%A4%A');
  });

  it.each([undefined, '', 'other=1', 'oauth_tx_extra=1'])(
    'returns undefined when cookie is absent in %j',
    (header) => {
      expect(CookieUtil.get(header, 'oauth_tx')).toBeUndefined();
    },
  );
});
