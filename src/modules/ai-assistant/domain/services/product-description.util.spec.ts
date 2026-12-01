import { describe, expect, it } from 'vitest';
import { sanitizeProductDescription } from './product-description.util.js';

describe('sanitizeProductDescription', () => {
  it('returns null for blank or tag-only descriptions', () => {
    expect(sanitizeProductDescription(null)).toBeNull();
    expect(sanitizeProductDescription(undefined)).toBeNull();
    expect(sanitizeProductDescription('   <p>&nbsp;</p>  ')).toBeNull();
  });

  it('strips HTML tags, collapses whitespace, and truncates safely', () => {
    expect(
      sanitizeProductDescription(
        '<p>Chất liệu <b>100% Cotton</b>&nbsp;mát.</p>',
      ),
    ).toBe('Chất liệu 100% Cotton mát.');

    const longText = 'A'.repeat(50);
    const truncated = sanitizeProductDescription(longText, 20);
    expect(truncated).toHaveLength(20);
    expect(truncated?.endsWith('…')).toBe(true);
  });
});
