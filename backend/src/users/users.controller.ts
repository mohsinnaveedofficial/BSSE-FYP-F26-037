import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
} from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { User } from './entities/user.entity';
import { UpdateRoleDto } from './dto/update-role.dto';
import { Role } from './enums/role.enum';
import { UsersService } from './users.service';

@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) { }

  @Roles(Role.SUPER_ADMIN)
  @Get()
  findAll() {
    return this.usersService.findAll();
  }

  /**
   * Platform owners can read any account. Team admins can read themselves and
   * members of their own team. Anyone else gets 404, so ids cannot be probed.
   */
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @Get(':id')
  async findOne(@CurrentUser() actor: User, @Param('id', ParseUUIDPipe) id: string) {
    const target = await this.usersService.findOneOrFail(id);
    const sameTeam = Boolean(actor.teamId) && target.teamId === actor.teamId;
    if (actor.role !== Role.SUPER_ADMIN && target.id !== actor.id && !sameTeam) {
      throw new NotFoundException('User not found');
    }
    return target;
  }

  @Roles(Role.SUPER_ADMIN)
  @Patch(':id/role')
  updateRole(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRoleDto,
  ) {
    return this.usersService.updateRole(id, dto.role);
  }
}

