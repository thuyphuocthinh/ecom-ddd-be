import {
  AggregateRoot,
  snowflake,
  DomainException,
  BackupErrorCodes,
} from '@/core/index.js';
import { BackupStatus, BackupTriggerType } from '@prisma/client';

export interface DatabaseBackupProps {
  filename: string;
  fileSizeBytes: bigint;
  checksum: string | null;
  status: BackupStatus;
  triggerType: BackupTriggerType;
  storageDriver: string; // 'local' | 'r2'
  storageKey: string | null;
  errorMessage: string | null;
  createdById: string | null;
  notes: string | null;
  createdAt?: Date;
  completedAt?: Date | null;
  updatedAt?: Date;
}

export class DatabaseBackup extends AggregateRoot<DatabaseBackupProps> {
  static create(
    props: {
      filename: string;
      triggerType: BackupTriggerType;
      storageDriver?: string;
      createdById?: string | null;
      notes?: string | null;
    },
    id?: string,
  ): DatabaseBackup {
    const backupId = id || snowflake.nextId();
    return new DatabaseBackup(
      {
        filename: props.filename,
        fileSizeBytes: 0n,
        checksum: null,
        status: BackupStatus.IN_PROGRESS,
        triggerType: props.triggerType,
        storageDriver: props.storageDriver || 'local',
        storageKey: null,
        errorMessage: null,
        createdById: props.createdById || null,
        notes: props.notes || null,
        createdAt: new Date(),
        completedAt: null,
        updatedAt: new Date(),
      },
      backupId,
    );
  }

  static reconstruct(props: DatabaseBackupProps, id: string): DatabaseBackup {
    const backup = new DatabaseBackup(props, id);
    if (props.createdAt) {
      (backup as unknown as { createdAt: Date }).createdAt = props.createdAt;
    }
    if (props.updatedAt) {
      backup.updatedAt = props.updatedAt;
    }
    return backup;
  }

  get filename(): string {
    return this.props.filename;
  }

  get fileSizeBytes(): bigint {
    return this.props.fileSizeBytes;
  }

  get checksum(): string | null {
    return this.props.checksum;
  }

  get status(): BackupStatus {
    return this.props.status;
  }

  get triggerType(): BackupTriggerType {
    return this.props.triggerType;
  }

  get storageDriver(): string {
    return this.props.storageDriver;
  }

  get storageKey(): string | null {
    return this.props.storageKey;
  }

  get errorMessage(): string | null {
    return this.props.errorMessage;
  }

  get createdById(): string | null {
    return this.props.createdById;
  }

  get notes(): string | null {
    return this.props.notes;
  }

  get completedAt(): Date | null {
    return this.props.completedAt ?? null;
  }

  public markCompleted(params: {
    fileSizeBytes: bigint;
    checksum: string;
    storageKey: string;
  }): void {
    if (this.props.status !== BackupStatus.IN_PROGRESS) {
      throw new DomainException(
        BackupErrorCodes.INVALID_STATE,
        `Cannot complete backup in status: ${this.props.status}`,
      );
    }
    this.props.status = BackupStatus.COMPLETED;
    this.props.fileSizeBytes = params.fileSizeBytes;
    this.props.checksum = params.checksum;
    this.props.storageKey = params.storageKey;
    this.props.completedAt = new Date();
    this.updatedAt = new Date();
  }

  public markFailed(errorMessage: string): void {
    if (this.props.status !== BackupStatus.IN_PROGRESS) {
      throw new DomainException(
        BackupErrorCodes.INVALID_STATE,
        `Cannot fail backup in status: ${this.props.status}`,
      );
    }
    this.props.status = BackupStatus.FAILED;
    this.props.errorMessage = errorMessage;
    this.props.completedAt = new Date();
    this.updatedAt = new Date();
  }
}
