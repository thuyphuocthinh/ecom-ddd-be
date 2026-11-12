import { AggregateRoot, snowflake } from '@/core/index.js';
import {
  ImportResourceType,
  ImportStatus,
  OnRowErrorPolicy,
} from '@prisma/client';

export interface CsvImportProps {
  adminId: string;
  resourceType: ImportResourceType;
  filename: string;
  storagePath: string;
  status: ImportStatus;
  onRowError: OnRowErrorPolicy;

  totalRows: number;
  processedRows: number;
  importedRows: number;
  errorRows: number;

  checkpointRow: number;
  version?: number;
  errorReportPath?: string | null;
  errorMessage?: string | null;

  createdAt?: Date;
  updatedAt?: Date;
  finishedAt?: Date | null;
}

export class CsvImport extends AggregateRoot<CsvImportProps> {
  static create(
    props: Omit<
      CsvImportProps,
      | 'status'
      | 'totalRows'
      | 'processedRows'
      | 'importedRows'
      | 'errorRows'
      | 'checkpointRow'
      | 'errorReportPath'
      | 'errorMessage'
      | 'finishedAt'
    >,
    id?: string,
  ): CsvImport {
    return new CsvImport(
      {
        ...props,
        status: ImportStatus.QUEUED,
        totalRows: 0,
        processedRows: 0,
        importedRows: 0,
        errorRows: 0,
        checkpointRow: 0,
        version: 0,
        errorReportPath: null,
        errorMessage: null,
        finishedAt: null,
      },
      id || snowflake.nextId(),
    );
  }

  // Khôi phục từ Database Persistence
  static reconstitute(props: CsvImportProps, id: string): CsvImport {
    return new CsvImport(props, id);
  }

  // Getters
  get adminId(): string {
    return this.props.adminId;
  }
  get resourceType(): ImportResourceType {
    return this.props.resourceType;
  }
  get filename(): string {
    return this.props.filename;
  }
  get storagePath(): string {
    return this.props.storagePath;
  }
  get status(): ImportStatus {
    return this.props.status;
  }
  get onRowError(): OnRowErrorPolicy {
    return this.props.onRowError;
  }
  get totalRows(): number {
    return this.props.totalRows;
  }
  get processedRows(): number {
    return this.props.processedRows;
  }
  get importedRows(): number {
    return this.props.importedRows;
  }
  get errorRows(): number {
    return this.props.errorRows;
  }
  get checkpointRow(): number {
    return this.props.checkpointRow;
  }
  get version(): number {
    return this.props.version ?? 0;
  }
  get errorReportPath(): string | null | undefined {
    return this.props.errorReportPath;
  }
  get errorMessage(): string | null | undefined {
    return this.props.errorMessage;
  }
  get finishedAt(): Date | null | undefined {
    return this.props.finishedAt;
  }

  get progressPercentage(): number {
    if (this.props.totalRows === 0) return 0;
    return Math.min(
      100,
      Math.round((this.props.processedRows / this.props.totalRows) * 100),
    );
  }

  // State transitions
  public startProcessing(totalRows?: number): void {
    if (
      this.props.status !== ImportStatus.QUEUED &&
      this.props.status !== ImportStatus.RUNNING
    ) {
      throw new Error(
        `Cannot start processing import in status: ${this.props.status}`,
      );
    }
    this.props.status = ImportStatus.RUNNING;
    if (typeof totalRows === 'number' && totalRows > 0) {
      this.props.totalRows = totalRows;
    }
    this.updatedAt = new Date();
  }

  public recordBatchProgress(params: {
    processedCount: number;
    importedCount: number;
    errorCount: number;
    checkpointRow: number;
  }): void {
    this.props.processedRows += params.processedCount;
    this.props.importedRows += params.importedCount;
    this.props.errorRows += params.errorCount;
    this.props.checkpointRow = params.checkpointRow;
    this.props.version = (this.props.version ?? 0) + 1;
    this.updatedAt = new Date();
  }

  public markCompleted(errorReportPath?: string): void {
    this.props.status = ImportStatus.SUCCEEDED;
    if (errorReportPath) {
      this.props.errorReportPath = errorReportPath;
    }
    this.props.finishedAt = new Date();
    this.updatedAt = new Date();
  }

  public markFailed(errorMessage: string): void {
    this.props.status = ImportStatus.FAILED;
    this.props.errorMessage = errorMessage;
    this.props.finishedAt = new Date();
    this.updatedAt = new Date();
  }
}
