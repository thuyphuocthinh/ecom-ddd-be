import { Readable } from 'node:stream';

export interface StorageUploadResult {
  storageDriver: string;
  storageKey: string;
}

export interface StorageDownloadResult {
  stream?: Readable;
  downloadUrl?: string;
  filename: string;
  fileSizeBytes: bigint;
}

export interface IBackupStoragePort {
  readonly driverName: string;
  upload(params: {
    tempFilePath: string;
    targetFilename: string;
  }): Promise<StorageUploadResult>;
  getDownload(
    storageKey: string,
    filename: string,
  ): Promise<StorageDownloadResult>;
  delete(storageKey: string): Promise<void>;
}
