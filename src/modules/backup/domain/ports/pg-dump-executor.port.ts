export interface DumpResult {
  tempFilePath: string;
  fileSizeBytes: bigint;
  checksum: string;
}

export interface IPgDumpExecutorPort {
  executeDump(backupFilename: string): Promise<DumpResult>;
  abortCurrentDump(): Promise<void>;
}
