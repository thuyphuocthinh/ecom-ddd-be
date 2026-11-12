import { stringify } from 'csv-stringify';
import { createWriteStream, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { ImportRowError } from '../../application/strategies/import-strategy.interface.js';

export class CsvErrorReporter {
  private stringifier: any;
  private writeStream: NodeJS.WritableStream | null = null;
  private hasWrittenHeaders = false;

  constructor(private readonly destinationFilePath: string) {
    const dir = dirname(destinationFilePath);
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }
  }

  public init(): void {
    this.writeStream = createWriteStream(this.destinationFilePath, {
      flags: 'a', // Append mode
    });
    this.stringifier = stringify({
      header: !this.hasWrittenHeaders,
      columns: ['row', 'identifier', 'field', 'code', 'detail'],
    });
    this.stringifier.pipe(this.writeStream);
    this.hasWrittenHeaders = true;
  }

  public writeErrors(errors: ImportRowError[]): void {
    if (errors.length === 0) return;
    if (!this.stringifier) {
      this.init();
    }
    for (const err of errors) {
      this.stringifier.write([
        err.row,
        err.identifier,
        err.field,
        err.code,
        err.detail,
      ]);
    }
  }

  public async close(): Promise<void> {
    return new Promise((resolve) => {
      if (this.stringifier && this.writeStream) {
        this.writeStream.on('finish', () => {
          resolve();
        });
        this.stringifier.end();
      } else {
        resolve();
      }
    });
  }
}
