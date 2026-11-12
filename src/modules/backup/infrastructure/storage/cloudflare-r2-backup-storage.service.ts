import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import * as fs from 'node:fs';
import {
  IBackupStoragePort,
  StorageUploadResult,
  StorageDownloadResult,
} from '../../domain/ports/backup-storage.port.js';
import { DomainException, BackupErrorCodes } from '@/core/index.js';

@Injectable()
export class CloudflareR2BackupStorageService implements IBackupStoragePort {
  readonly driverName = 'r2';
  private readonly logger = new Logger(CloudflareR2BackupStorageService.name);
  private readonly s3Client: S3Client;
  private readonly bucketName: string;
  private readonly r2Prefix: string;

  constructor(private readonly configService: ConfigService) {
    const accountId = this.configService.get<string>('R2_ACCOUNT_ID', '');
    const accessKeyId = this.configService.get<string>('R2_ACCESS_KEY_ID', '');
    const secretAccessKey = this.configService.get<string>(
      'R2_SECRET_ACCESS_KEY',
      '',
    );
    this.bucketName = this.configService.get<string>('R2_BUCKET_NAME', '');
    this.r2Prefix = this.configService.get<string>(
      'BACKUP_R2_PREFIX',
      'backups',
    );

    const endpoint = `https://${accountId}.r2.cloudflarestorage.com`;

    this.s3Client = new S3Client({
      region: 'auto',
      endpoint,
      credentials: {
        accessKeyId,
        secretAccessKey,
      },
    });
  }

  async upload(params: {
    tempFilePath: string;
    targetFilename: string;
  }): Promise<StorageUploadResult> {
    const key = `${this.r2Prefix}/${params.targetFilename}`;
    try {
      const fileStream = fs.createReadStream(params.tempFilePath);
      const stats = fs.statSync(params.tempFilePath);

      await this.s3Client.send(
        new PutObjectCommand({
          Bucket: this.bucketName,
          Key: key,
          Body: fileStream,
          ContentLength: stats.size,
          ContentType: 'application/octet-stream',
        }),
      );

      if (fs.existsSync(params.tempFilePath)) {
        fs.unlinkSync(params.tempFilePath);
      }

      this.logger.log(`Uploaded to Cloudflare R2 successfully: ${key}`);

      return {
        storageDriver: this.driverName,
        storageKey: key,
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      throw new DomainException(
        BackupErrorCodes.STORAGE_FAILED,
        `Upload to Cloudflare R2 failed: ${message}`,
      );
    }
  }

  async getDownload(
    storageKey: string,
    filename: string,
  ): Promise<StorageDownloadResult> {
    try {
      const command = new GetObjectCommand({
        Bucket: this.bucketName,
        Key: storageKey,
        ResponseContentDisposition: `attachment; filename="${filename}"`,
      });

      const downloadUrl = await getSignedUrl(this.s3Client, command, {
        expiresIn: 900,
      });

      return {
        downloadUrl,
        filename,
        fileSizeBytes: 0n,
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      throw new DomainException(
        BackupErrorCodes.STORAGE_FAILED,
        `Generating pre-signed URL from Cloudflare R2 failed: ${message}`,
      );
    }
  }

  async delete(storageKey: string): Promise<void> {
    try {
      await this.s3Client.send(
        new DeleteObjectCommand({
          Bucket: this.bucketName,
          Key: storageKey,
        }),
      );
      this.logger.log(`Deleted file on Cloudflare R2: ${storageKey}`);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Failed to delete file on Cloudflare R2: ${message}`);
    }
  }
}
