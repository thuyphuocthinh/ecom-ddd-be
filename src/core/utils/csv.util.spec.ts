import { describe, it, expect } from 'vitest';
import { CsvUtil } from './csv.util.js';

describe('CsvUtil', () => {
  it('escapes cells containing double quotes and special characters', () => {
    expect(CsvUtil.escapeCell('Hello "World"')).toBe('"Hello ""World"""');
    expect(CsvUtil.escapeCell(123)).toBe('"123"');
    expect(CsvUtil.escapeCell(null)).toBe('""');
    expect(CsvUtil.escapeCell(undefined)).toBe('""');
    expect(CsvUtil.escapeCell(true)).toBe('"true"');
  });

  it('defuses text that a spreadsheet would run as a formula', () => {
    expect(CsvUtil.escapeCell('=HYPERLINK("http://evil")')).toBe(
      `"'=HYPERLINK(""http://evil"")"`,
    );
    expect(CsvUtil.escapeCell('+1 555')).toBe(`"'+1 555"`);
    expect(CsvUtil.escapeCell('-2+3')).toBe(`"'-2+3"`);
    expect(CsvUtil.escapeCell('@SUM(A1)')).toBe(`"'@SUM(A1)"`);
    expect(CsvUtil.escapeCell('\tcmd')).toBe(`"'\tcmd"`);
  });

  it('keeps negative numbers as numbers and ordinary text untouched', () => {
    expect(CsvUtil.escapeCell(-5)).toBe('"-5"');
    expect(CsvUtil.escapeCell('Nguyễn Văn A')).toBe('"Nguyễn Văn A"');
    expect(CsvUtil.escapeCell('a=b')).toBe('"a=b"');
  });

  it('builds CSV string with UTF-8 BOM, escaped headers, and rows', () => {
    const headers = ['Mã đơn', 'Khách hàng', 'Tổng tiền'];
    const rows = [
      ['ord_1', 'Nguyễn Văn A', 150000],
      ['ord_2', 'Trần "B"', null],
    ];

    const result = CsvUtil.buildCsv(headers, rows);

    expect(result.startsWith('﻿')).toBe(true);
    const lines = result.slice(1).split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe('"Mã đơn","Khách hàng","Tổng tiền"');
    expect(lines[1]).toBe('"ord_1","Nguyễn Văn A","150000"');
    expect(lines[2]).toBe('"ord_2","Trần ""B""",""');
  });
});
