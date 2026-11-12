import { OnRowErrorPolicy } from '@prisma/client';

export class StartCsvImportCommand {
  constructor(
    public readonly adminId: string,
    public readonly resourceTypeRaw: string,
    public readonly filename?: string,
    public readonly buffer?: Buffer,
    public readonly onRowError?: OnRowErrorPolicy,
  ) {}
}
