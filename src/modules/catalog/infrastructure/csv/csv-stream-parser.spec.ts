import { describe, it, expect } from 'vitest';
import { Readable } from 'node:stream';
import { CsvStreamParser } from './csv-stream-parser.js';

describe('CsvStreamParser', () => {
  describe('fastValidateHeaders', () => {
    it('should return isValid=true when all required headers are present', async () => {
      const csvData =
        'name,slug,categoryId,status\nProduct A,prod-a,cat-1,DRAFT\n';
      const stream = Readable.from(Buffer.from(csvData));

      const result = await CsvStreamParser.fastValidateHeaders(stream, [
        'name',
        'slug',
        'categoryId',
      ]);

      expect(result.isValid).toBe(true);
      expect(result.missingHeaders).toHaveLength(0);
      expect(result.detectedHeaders).toEqual([
        'name',
        'slug',
        'categoryId',
        'status',
      ]);
    });

    it('should return isValid=false and missing headers when headers are missing', async () => {
      const csvData = 'name,description\nProduct A,Desc\n';
      const stream = Readable.from(Buffer.from(csvData));

      const result = await CsvStreamParser.fastValidateHeaders(stream, [
        'name',
        'slug',
        'categoryId',
      ]);

      expect(result.isValid).toBe(false);
      expect(result.missingHeaders).toEqual(['slug', 'categoryId']);
    });

    it('should strip UTF-8 BOM from Windows Excel files and detect clean headers', async () => {
      const bomBuffer = Buffer.from([0xef, 0xbb, 0xbf]);
      const csvBuffer = Buffer.from(
        'name,slug,categoryId\nProduct A,prod-a,cat-1\n',
      );
      const combined = Buffer.concat([bomBuffer, csvBuffer]);
      const stream = Readable.from(combined);

      const result = await CsvStreamParser.fastValidateHeaders(stream, [
        'name',
        'slug',
        'categoryId',
      ]);

      expect(result.isValid).toBe(true);
      expect(result.detectedHeaders[0]).toBe('name');
    });
  });

  describe('streamBatches', () => {
    it('should chunk rows into specified batch sizes', async () => {
      const csvData =
        'skuCode,productId,price,onHand\n' +
        'SKU-1,P-1,100,10\n' +
        'SKU-2,P-1,200,20\n' +
        'SKU-3,P-2,300,30\n' +
        'SKU-4,P-2,400,40\n' +
        'SKU-5,P-3,500,50\n';

      const stream = Readable.from(Buffer.from(csvData));
      const batches = [];

      for await (const chunk of CsvStreamParser.streamBatches(stream, {
        batchSize: 2,
      })) {
        batches.push(chunk);
      }

      expect(batches).toHaveLength(3);
      expect(batches[0].batch).toHaveLength(2);
      expect(batches[0].startRowNumber).toBe(1);
      expect(batches[0].endRowNumber).toBe(2);

      expect(batches[1].batch).toHaveLength(2);
      expect(batches[1].startRowNumber).toBe(3);
      expect(batches[1].endRowNumber).toBe(4);

      expect(batches[2].batch).toHaveLength(1);
      expect(batches[2].startRowNumber).toBe(5);
      expect(batches[2].endRowNumber).toBe(5);
    });

    it('should skip rows up to skipRows (checkpoint recovery)', async () => {
      const csvData =
        'code,name,type,value\n' +
        'V1,Sale 1,FIXED,100\n' +
        'V2,Sale 2,FIXED,200\n' +
        'V3,Sale 3,FIXED,300\n' +
        'V4,Sale 4,FIXED,400\n';

      const stream = Readable.from(Buffer.from(csvData));
      const batches = [];

      // Checkpoint was at row 2, so skipRows = 2
      for await (const chunk of CsvStreamParser.streamBatches(stream, {
        batchSize: 2,
        skipRows: 2,
      })) {
        batches.push(chunk);
      }

      expect(batches).toHaveLength(1);
      expect(batches[0].batch).toHaveLength(2);
      expect(batches[0].startRowNumber).toBe(3);
      expect(batches[0].endRowNumber).toBe(4);
      expect(batches[0].batch[0].code).toBe('V3');
      expect(batches[0].batch[1].code).toBe('V4');
    });
  });
});
