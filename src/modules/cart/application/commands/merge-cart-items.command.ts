export interface MergeCartItemInput {
  skuId: string;
  quantity: number;
}

/** Merges a guest cart (kept in the browser) into the cart of the user who just signed in. */
export class MergeCartItemsCommand {
  constructor(
    public readonly userId: string,
    public readonly items: MergeCartItemInput[],
  ) {}
}
