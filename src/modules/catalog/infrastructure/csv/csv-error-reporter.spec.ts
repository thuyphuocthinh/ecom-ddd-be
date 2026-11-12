import { describe, it, expect, afterEach } from 'vitest';
import { existsSync, unlinkSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CsvErrorReporter } from './csv-error-reporter.js';

describe('CsvErrorReporter', () => {
  const testFilePath = join(process.cwd(), 'temp', 'test_errors.csv');

  afterEach(() => {
    if (existsSync(testFilePath)) {
      unlinkSync(testFilePath);
    }
  });

  it('should write errors with RFC 9457 headers', async () => {
    const reporter = new CsvErrorReporter(testFilePath);

    reporter.writeErrors([
      {
        row: 1,
        identifier: 'SKU-001',
        field: 'price',
        code: 'INVALID_DATA',
        detail: 'Price cannot be negative',
      },
      {
        row: 5,
        identifier: 'SKU-005',
        field: 'productId',
        code: 'REQUIRED',
        detail: 'productId is required',
      },
    ]);

    await reporter.close();

    expect(existsSync(testFilePath)).toBe(true);
    const content = readFileSync(testFilePath, 'utf8');
    const lines = content.trim().split('\n');

    expect(lines[0].trim()).toBe('row,identifier,field,code,detail');
    expect(lines[1].trim()).toBe(
      '1,SKU-001,price,INVALID_DATA,Price cannot be negative',
    );
    expect(lines[2].trim()).toBe(
      '5,SKU-005,productId,REQUIRED,productId is required',
    );
  });

  it('should not create a file if no errors are written', async () => {
    const reporter = new CsvErrorReporter(testFilePath);
    reporter.writeErrors([]);
    await reporter.close();

    expect(existsSync(testFilePath)).toBe(false);
  });
});
