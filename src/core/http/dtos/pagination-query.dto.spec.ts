import { describe, it, expect } from 'vitest';
import { ValidationPipe } from '@nestjs/common';
import {
  CursorPaginationQueryDto,
  WithCursorPagination,
} from './cursor-pagination-query.dto.js';
import {
  NumberedPaginationQueryDto,
  WithPageNumber,
} from './numbered-pagination-query.dto.js';

describe('the query fields of a list', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });
  const parse = <T>(metatype: new () => T, query: Record<string, unknown>) =>
    pipe.transform(query, { type: 'query', metatype }) as Promise<T>;
  const refused = (promise: Promise<unknown>) =>
    expect(promise).rejects.toMatchObject({ status: 400 });

  it('CursorPaginationQueryDto defaults to 20 and has no cursor', async () => {
    const query = await parse(CursorPaginationQueryDto, {});

    expect(query.limit).toBe(20);
    expect(query.cursor).toBeUndefined();
  });

  it.each([1, 20, 50])('accepts limit %s', async (limit) => {
    expect(
      (await parse(CursorPaginationQueryDto, { limit: String(limit) })).limit,
    ).toBe(limit);
  });

  it.each(['0', '-1', '51', '1000', '1.5', 'abc', ''])(
    'refuses limit %s',
    async (limit) => {
      await refused(parse(CursorPaginationQueryDto, { limit }));
    },
  );

  it('refuses a cursor that is too long', async () => {
    await refused(parse(CursorPaginationQueryDto, { cursor: 'x'.repeat(101) }));
  });

  it('adds limit and cursor to another query class, with the same checks', async () => {
    class Filters {}
    class WithFilters extends WithCursorPagination(Filters) {}

    const query = await parse(WithFilters, { limit: '5', cursor: 'abc' });

    expect(query).toMatchObject({ limit: 5, cursor: 'abc' });
    await refused(parse(WithFilters, { limit: '51' }));
  });

  it('adds a page number, from 1', async () => {
    class Paged extends WithPageNumber(WithCursorPagination(class {})) {}

    expect((await parse(Paged, { page: '3', limit: '10' })).page).toBe(3);
    await refused(parse(Paged, { page: '0' }));
    await refused(parse(Paged, { page: '1.5' }));
    await refused(parse(Paged, { page: 'x' }));
    expect((await parse(Paged, {})).page).toBeUndefined();
  });

  it('NumberedPaginationQueryDto defaults to page 1 and 10 rows, and has no cursor', async () => {
    const query = await parse(NumberedPaginationQueryDto, {});

    expect(query).toMatchObject({ page: 1, limit: 10 });
    expect(query).not.toHaveProperty('cursor');
  });

  it('NumberedPaginationQueryDto accepts up to 100 rows and refuses more', async () => {
    expect(
      (await parse(NumberedPaginationQueryDto, { limit: '100' })).limit,
    ).toBe(100);
    await refused(parse(NumberedPaginationQueryDto, { limit: '101' }));
    await refused(parse(NumberedPaginationQueryDto, { page: '0' }));
    await refused(parse(NumberedPaginationQueryDto, { cursor: 'abc' }));
  });
});
