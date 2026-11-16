import { ICommand } from '@nestjs/cqrs';
import { UpdateRoleDto } from '../../presentation/dtos/admin-role.dto.js';

export class UpdateRoleCommand implements ICommand {
  constructor(
    public readonly roleId: string,
    public readonly dto: UpdateRoleDto,
  ) {}
}
