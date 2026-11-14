export interface UploadImageResult {
  url: string;
  publicId: string;
  format: string;
  size: number;
}

export class UploadProductImageCommand {
  constructor(
    public readonly image: Buffer | undefined,
    public readonly originalname?: string,
  ) {}
}
