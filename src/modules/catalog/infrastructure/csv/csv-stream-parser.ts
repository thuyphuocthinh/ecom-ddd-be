import { parse } from 'csv-parse';
import { Readable } from 'node:stream';

export interface HeaderValidationResult {
  isValid: boolean;
  detectedHeaders: string[];
  missingHeaders: string[];
}

export interface BatchChunk {
  batch: Record<string, string>[];
  startRowNumber: number;
  endRowNumber: number;
}

export class CsvStreamParser {
  /**
   * Fast Header Validation (< 100ms):
   * Chỉ parse 1 dòng đầu tiên của stream để kiểm tra headers, sau đó destroy stream ngay lập tức.
   */
  static async fastValidateHeaders(
    fileStream: Readable,
    requiredHeaders: string[],
  ): Promise<HeaderValidationResult> {
    return new Promise((resolve, reject) => {
      const parser = parse({
        delimiter: ',',
        columns: false,
        to_line: 1, // Chỉ đọc duy nhất 1 dòng
        trim: true,
        skip_empty_lines: true,
        bom: true, // Tự động nhận diện và bóc tách UTF-8 BOM (\uFEFF) từ Excel Windows
      });

      fileStream.pipe(parser);

      parser.on('data', (row: string[]) => {
        const detectedHeaders = row.map((h) => h.trim());
        const lowerDetected = detectedHeaders.map((h) => h.toLowerCase());
        const missingHeaders = requiredHeaders.filter(
          (req) => !lowerDetected.includes(req.toLowerCase()),
        );

        fileStream.destroy();
        resolve({
          isValid: missingHeaders.length === 0,
          detectedHeaders,
          missingHeaders,
        });
      });

      parser.on('error', (err) => {
        fileStream.destroy();
        reject(err);
      });
    });
  }

  /**
   * Async Generator đọc theo từng batch 500 dòng và tự động nhảy cóc qua checkpoint nếu retry.
   */
  static async *streamBatches(
    fileStream: Readable,
    options: {
      batchSize?: number;
      skipRows?: number; // checkpointRow: số dòng đã xử lý xong trước đó
    } = {},
  ): AsyncGenerator<BatchChunk> {
    const batchSize = options.batchSize || 500;
    const skipRows = options.skipRows || 0;

    const parser = fileStream.pipe(
      parse({
        columns: true,
        skip_empty_lines: true,
        trim: true,
        bom: true, // Đảm bảo key đầu tiên của record không dính ký tự BOM ẩn
      }),
    );

    let currentRow = 0;
    let currentBatch: Record<string, string>[] = [];
    let batchStartRow = 0;

    for await (const record of parser) {
      currentRow++;

      // Bỏ qua các dòng đã hoàn tất ở lần chạy trước
      if (currentRow <= skipRows) {
        continue;
      }

      if (currentBatch.length === 0) {
        batchStartRow = currentRow;
      }

      currentBatch.push(record as Record<string, string>);

      if (currentBatch.length >= batchSize) {
        yield {
          batch: currentBatch,
          startRowNumber: batchStartRow,
          endRowNumber: currentRow,
        };
        currentBatch = [];
      }
    }

    if (currentBatch.length > 0) {
      yield {
        batch: currentBatch,
        startRowNumber: batchStartRow,
        endRowNumber: currentRow,
      };
    }
  }
}
