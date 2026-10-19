import { IQuery } from '@nestjs/cqrs';

/** How many products there are in each status (and in all), for the tabs of the admin list. */
export class GetProductCountsQuery implements IQuery {}
