import { ICommand } from '@nestjs/cqrs';
import { CreateRoleDto } from '../../presentation/dtos/admin-role.dto.js';

export class CreateRoleCommand implements ICommand {
  constructor(public readonly dto: CreateRoleDto) {}
}
