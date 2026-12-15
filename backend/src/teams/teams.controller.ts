import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { User } from '../users/entities/user.entity';
import { Role } from '../users/enums/role.enum';
import { InviteMemberDto, UpdateTeamDto } from './dto/team.dto';
import { TeamsService } from './teams.service';

@Controller('teams/current')
export class TeamsController {
  constructor(private readonly teamsService: TeamsService) { }

  @Get()
  async overview(@CurrentUser() user: User) {
    const { team } = await this.teamsService.ensureTeam(user);
    if (!team) {
      throw new ForbiddenException('Platform admins do not have a team workspace');
    }
    return this.teamsService.getOverview(team.id);
  }

  @Roles(Role.ADMIN)
  @Patch()
  rename(@CurrentUser() user: User, @Body() dto: UpdateTeamDto) {
    this.teamsService.assertTeamAdmin(user);
    return this.teamsService.rename(user.teamId, dto.name);
  }

  @Roles(Role.ADMIN)
  @HttpCode(HttpStatus.OK)
  @Post('onboarding/complete')
  completeOnboarding(@CurrentUser() user: User) {
    this.teamsService.assertTeamAdmin(user);
    return this.teamsService.completeOnboarding(user.teamId);
  }

  @Roles(Role.ADMIN)
  @Post('invitations')
  invite(@CurrentUser() user: User, @Body() dto: InviteMemberDto) {
    this.teamsService.assertTeamAdmin(user);
    return this.teamsService.invite(user, dto.email);
  }

  @Roles(Role.ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete('invitations/:id')
  revoke(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    this.teamsService.assertTeamAdmin(user);
    return this.teamsService.revokeInvitation(user.teamId, id);
  }
}
