export class GetOrderReviewStatusQuery {
  constructor(
    public readonly userId: string,
    public readonly orderId: string,
  ) {}
}
