import type { UploadImageResult } from './upload-product-image.command.js';

export class UploadProductImagesCommand {
  constructor(public readonly images: (Buffer | undefined)[]) {}
}

export interface UploadMultipleImagesResult {
  items: UploadImageResult[];
}
