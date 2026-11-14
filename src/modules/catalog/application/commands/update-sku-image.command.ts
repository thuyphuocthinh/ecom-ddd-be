import { ICommand } from '@nestjs/cqrs';

export class UpdateSkuImageCommand implements ICommand {
  constructor(
    public readonly productId: string,
    public readonly skuId: string,
    public readonly imageUrl?: string | null,
  ) {}
}
