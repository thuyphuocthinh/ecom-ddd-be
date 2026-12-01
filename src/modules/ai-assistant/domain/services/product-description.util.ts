export const PRODUCT_DESCRIPTION_MAX_CHARS = 1000;

/** Loại bỏ HTML tag/khoảng trắng thừa và cắt gọn mô tả sản phẩm cho LLM. */
export function sanitizeProductDescription(
  raw: string | null | undefined,
  maxChars: number = PRODUCT_DESCRIPTION_MAX_CHARS,
): string | null {
  if (!raw) return null;
  const plain = raw
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!plain) return null;
  if (plain.length <= maxChars) return plain;
  return `${plain.slice(0, maxChars - 1).trimEnd()}…`;
}
