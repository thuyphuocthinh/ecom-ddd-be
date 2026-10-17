import { ICommand } from '@nestjs/cqrs';

/** Sweep: give back the uses taken for orders that were never saved (the process died in between). */
export class RepairLeakedVoucherTakesCommand implements ICommand {}
