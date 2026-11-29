import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { spawn, ChildProcess } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import {
  IPgDumpExecutorPort,
  DumpResult,
} from '../../domain/ports/pg-dump-executor.port.js';
import { DomainException, BackupErrorCodes } from '@/core/index.js';

@Injectable()
export class DockerPgDumpExecutorService implements IPgDumpExecutorPort {
  private readonly logger = new Logger(DockerPgDumpExecutorService.name);
  private currentProcess: ChildProcess | null = null;

  constructor(private readonly configService: ConfigService) {}

  async executeDump(backupFilename: string): Promise<DumpResult> {
    const container = this.configService.get<string>(
      'BACKUP_DOCKER_CONTAINER',
      'ecom_postgres',
    );
    const user = this.configService.get<string>('BACKUP_DB_USER', 'root');
    const database = this.configService.get<string>(
      'BACKUP_DB_NAME',
      'ecom_db',
    );
    const tempDir = this.configService.get<string>(
      'BACKUP_TEMP_DIR',
      './temp/backups',
    );

    const resolvedTempDir = path.resolve(process.cwd(), tempDir);
    if (!fs.existsSync(resolvedTempDir)) {
      fs.mkdirSync(resolvedTempDir, { recursive: true });
    }

    const tempFilePath = path.join(resolvedTempDir, backupFilename);
    const writeStream = fs.createWriteStream(tempFilePath);
    const hash = crypto.createHash('sha256');

    this.logger.log(
      `Starting pg_dump via Docker container [${container}] to: ${tempFilePath}`,
    );

    return new Promise<DumpResult>((resolve, reject) => {
      const args = [
        'exec',
        '-i',
        container,
        'pg_dump',
        '-U',
        user,
        '-d',
        database,
        '-F',
        'c',
      ];

      const child = spawn('docker', args, {
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      this.currentProcess = child;

      let stderrData = '';

      child.stdout.on('data', (chunk: Buffer) => {
        hash.update(chunk);
        writeStream.write(chunk);
      });

      child.stderr.on('data', (chunk: Buffer) => {
        stderrData += chunk.toString();
      });

      child.on('error', (err: Error) => {
        this.currentProcess = null;
        writeStream.end();
        if (fs.existsSync(tempFilePath)) {
          fs.unlinkSync(tempFilePath);
        }
        reject(
          new DomainException(
            BackupErrorCodes.DUMP_FAILED,
            `Cannot execute docker command: ${err.message}`,
          ),
        );
      });

      child.on('close', (code: number | null) => {
        this.currentProcess = null;
        writeStream.end(() => {
          if (code !== 0) {
            if (fs.existsSync(tempFilePath)) {
              fs.unlinkSync(tempFilePath);
            }
            reject(
              new DomainException(
                BackupErrorCodes.DUMP_FAILED,
                `pg_dump failed with exit code ${code}: ${stderrData.trim() || 'Unknown error'}`,
              ),
            );
            return;
          }

          try {
            const stats = fs.statSync(tempFilePath);
            const checksum = hash.digest('hex');
            this.logger.log(
              `Dump completed successfully: ${backupFilename} (${stats.size} bytes, SHA-256: ${checksum})`,
            );
            resolve({
              tempFilePath,
              fileSizeBytes: BigInt(stats.size),
              checksum,
            });
          } catch (err: unknown) {
            const message = err instanceof Error ? err.message : String(err);
            reject(
              new DomainException(
                BackupErrorCodes.DUMP_FAILED,
                `Failed to calculate file stats: ${message}`,
              ),
            );
          }
        });
      });
    });
  }

  async abortCurrentDump(): Promise<void> {
    if (this.currentProcess && !this.currentProcess.killed) {
      this.logger.warn('Aborting current pg_dump process...');
      this.currentProcess.kill('SIGKILL');
      this.currentProcess = null;
    }
  }
}
