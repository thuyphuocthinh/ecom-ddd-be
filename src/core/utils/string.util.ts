import slugify from 'slugify';
import { randomBytes } from 'crypto';

const VND_FORMATTER = new Intl.NumberFormat('vi-VN');

export class StringUtil {
  static slugify(text: string): string {
    return slugify(text, {
      replacement: '-',
      remove: undefined,
      lower: true,
      strict: true,
      locale: 'vi',
      trim: true,
    });
  }

  /**
   * Makes text safe to put inside a LIKE / ILIKE pattern: a percent sign, an underscore and a
   * backslash would otherwise act as wildcards or escapes, so a search for "50%" would match
   * everything that starts with 50. Postgres uses the backslash as the escape character by default.
   */
  static escapeLike(text: string): string {
    return text.replace(/[\\%_]/g, '\\$&');
  }

  static generateOrderCode(prefix = 'ORD'): string {
    const timestamp = Date.now().toString(36).toUpperCase();
    const random = randomBytes(2).toString('hex').toUpperCase();
    return `${prefix}-${timestamp}-${random}`;
  }

  static boundedTrimmed(value: unknown, maxLength: number): string | undefined {
    if (typeof value !== 'string') return undefined;
    const trimmed = value.trim();
    if (!trimmed || trimmed.length > maxLength) return undefined;
    return trimmed;
  }

  static nonEmpty(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }

  static formatVnd(amount: unknown): string {
    const num = Number(amount);
    if (!Number.isFinite(num)) return '';
    return `${VND_FORMATTER.format(num)}₫`;
  }

  static shortId(id: string, length = 10): string {
    return id.length > length ? `#${id.slice(0, length)}` : `#${id}`;
  }
}
