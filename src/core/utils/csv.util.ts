const FORMULA_START = /^[=+\-@\t\r]/;

/**
 * Stateless utility to format tabular data into RFC 4180 compliant CSV strings.
 * Prepends UTF-8 BOM (\uFEFF) to guarantee proper Vietnamese and Unicode rendering in Excel.
 */
export class CsvUtil {
  /** The most rows an export reads from the database, so one click cannot load a whole table. */
  static readonly MAX_EXPORT_ROWS = 10_000;

  /**
   * Escapes a single cell: null/undefined become empty string, inner double-quotes are doubled,
   * and the final string is wrapped in quotes.
   *
   * Text that starts with `=`, `+`, `-` or `@` (or a tab / carriage return) would be run as a
   * formula when the file is opened in Excel, e.g. a customer who names themselves
   * `=HYPERLINK("http://evil")`. A leading `'` makes the spreadsheet show it as plain text.
   * Numbers are left alone, so a negative amount stays a number.
   */
  static escapeCell(val: unknown): string {
    if (val === null || val === undefined) return '""';
    let str = String(val);
    if (typeof val === 'string' && FORMULA_START.test(str)) {
      str = `'${str}`;
    }
    return `"${str.replace(/"/g, '""')}"`;
  }

  /**
   * Builds a full CSV string with UTF-8 BOM, escaped headers, and CRLF-separated rows.
   */
  static buildCsv(
    headers: readonly string[],
    rows: readonly (readonly (
      string | number | boolean | null | undefined
    )[])[],
  ): string {
    const headerLine = headers.map(CsvUtil.escapeCell).join(',');
    const rowLines = rows.map((row) => row.map(CsvUtil.escapeCell).join(','));
    return '\uFEFF' + [headerLine, ...rowLines].join('\r\n');
  }
}
