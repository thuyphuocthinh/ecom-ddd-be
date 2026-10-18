/**
 * Stateless utility to format tabular data into RFC 4180 compliant CSV strings.
 * Prepends UTF-8 BOM (\uFEFF) to guarantee proper Vietnamese and Unicode rendering in Excel.
 */
export class CsvUtil {
  /**
   * Escapes a single cell: null/undefined become empty string, inner double-quotes are doubled,
   * and the final string is wrapped in quotes.
   */
  static escapeCell(val: unknown): string {
    if (val === null || val === undefined) return '""';
    const str = String(val).replace(/"/g, '""');
    return `"${str}"`;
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
