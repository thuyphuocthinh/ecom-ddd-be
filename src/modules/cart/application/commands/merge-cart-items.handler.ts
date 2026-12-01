import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject } from '@nestjs/common';
import { SkuLookupService } from '../../../catalog/application/index.js';
import { MergeCartItemsCommand } from './merge-cart-items.command.js';
import type { MergeCartItemInput } from './merge-cart-items.command.js';
import type {
  ICartStore,
  MergeLine,
  MergeLineOutcome,
} from '../../domain/index.js';

export type MergeOutcomeKind = 'merged' | 'capped' | 'unavailable' | 'cartFull';

export interface MergeCartItemResult {
  skuId: string;
  outcome: MergeOutcomeKind;
  /** Units of the line after the merge; null when the item was skipped */
  quantity: number | null;
}

export interface MergeCartResult {
  /** One per SKU, in the order the SKU first appears in the request */
  results: MergeCartItemResult[];
  lineCount: number;
}

/**
 * Merges a guest cart into the cart: the same SKU sent twice counts once (units added up), the
 * catalog is asked once for every SKU, and every item that can be bought goes in through ONE
 * store call (one script). A limit never refuses the whole request; each item says what happened.
 */
@CommandHandler(MergeCartItemsCommand)
export class MergeCartItemsHandler implements ICommandHandler<
  MergeCartItemsCommand,
  MergeCartResult
> {
  constructor(
    @Inject('ICartStore') private readonly store: ICartStore,
    private readonly skus: SkuLookupService,
  ) {}

  async execute({
    userId,
    items,
  }: MergeCartItemsCommand): Promise<MergeCartResult> {
    const wanted = this.addUpRepeats(items);
    const found = await this.skus.findMany(wanted.map((item) => item.skuId));

    const toMerge: MergeLine[] = [];
    for (const item of wanted) {
      const sku = found.get(item.skuId);
      if (sku?.published) {
        toMerge.push({ ...item, price: sku.price });
      }
    }

    let merged = new Map<string, MergeLineOutcome>();
    let lineCount: number;
    if (toMerge.length > 0) {
      const outcome = await this.store.merge(userId, toMerge);
      merged = new Map(outcome.lines.map((line) => [line.skuId, line]));
      lineCount = outcome.lineCount;
    } else {
      lineCount = (await this.store.read(userId)).length;
    }

    return {
      results: wanted.map(({ skuId }) => this.resultOf(skuId, merged)),
      lineCount,
    };
  }

  /** One entry per SKU, at the place it first appears, with the units of all its repeats. */
  private addUpRepeats(items: MergeCartItemInput[]): MergeCartItemInput[] {
    const bySku = new Map<string, MergeCartItemInput>();
    for (const { skuId, quantity } of items) {
      const seen = bySku.get(skuId);
      if (seen) seen.quantity += quantity;
      else bySku.set(skuId, { skuId, quantity });
    }
    return [...bySku.values()];
  }

  private resultOf(
    skuId: string,
    merged: Map<string, MergeLineOutcome>,
  ): MergeCartItemResult {
    const line = merged.get(skuId);
    if (!line) return { skuId, outcome: 'unavailable', quantity: null };
    if (line.kind === 'cartFull') {
      return { skuId, outcome: 'cartFull', quantity: null };
    }
    return { skuId, outcome: line.kind, quantity: line.quantity };
  }
}
