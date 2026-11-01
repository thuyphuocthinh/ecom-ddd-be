import { IQuery } from '@nestjs/cqrs';

export class SuggestProductsQuery implements IQuery {
  constructor(
    public readonly query: string,
    public readonly limit: number = 4,
  ) {}
}
