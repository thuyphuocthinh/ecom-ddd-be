export class CreateReviewCommand {
  constructor(
    public readonly userId: string,
    public readonly orderId: string,
    public readonly skuId: string,
    public readonly rating: number,
    public readonly comment?: string | null,
  ) {}
}
