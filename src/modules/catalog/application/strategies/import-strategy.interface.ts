import { ImportResourceType, OnRowErrorPolicy, Prisma } from '@prisma/client';

export interface ImportRowError {
  row: number;
  identifier: string;
  field: string;
  code: string;
  detail: string;
}

export interface BatchProcessResult {
  processedCount: number;
  importedCount: number;
  errorCount: number;
  errors: ImportRowError[];
  /** Danh sách ID các sản phẩm cha bị ảnh hưởng/thay đổi để đồng bộ Elasticsearch */
  affectedProductIds?: string[];
}

export interface IImportStrategy {
  readonly resourceType: ImportResourceType;
  readonly requiredHeaders: string[];

  validateHeaders(headers: string[]): {
    isValid: boolean;
    missingHeaders: string[];
  };

  processBatch(
    tx: Prisma.TransactionClient,
    rows: Record<string, string>[],
    startRowIndex: number,
    onRowError: OnRowErrorPolicy,
  ): Promise<BatchProcessResult>;
}
