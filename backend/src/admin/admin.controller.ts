import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { UpdateTeamDto } from '../teams/dto/team.dto';
import { User } from '../users/entities/user.entity';
import { Role } from '../users/enums/role.enum';
import { AdminService } from './admin.service';
import { AssignProjectOwnerDto } from './dto/assign-project-owner.dto';
import { ListAdminPageQueryDto } from './dto/list-admin-page-query.dto';

/**
 * Platform-wide data for super admins. Every route is refused for team admins and
 * members. Platform owners have no workspace, so these routes never scope by team.
 */
@Controller('admin')
@Roles(Role.SUPER_ADMIN)
export class AdminController {
  constructor(private readonly admin: AdminService) { }

  @Get('overview')
  overview() {
    return this.admin.getOverview();
  }

  @Get('workspaces')
  workspaces(@Query() query: ListAdminPageQueryDto) {
    return this.admin.listWorkspaces(query.page ?? 1, query.perPage ?? 30);
  }

  @Get('workspaces/:id')
  workspace(@Param('id', ParseUUIDPipe) id: string) {
    return this.admin.getWorkspace(id);
  }

  @Patch('workspaces/:id')
  renameWorkspace(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateTeamDto) {
    return this.admin.renameWorkspace(id, dto.name);
  }

  /** Moves a repository to another account. Audited on the repository. */
  @Patch('projects/:id/owner')
  assignOwner(
    @CurrentUser() actor: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignProjectOwnerDto,
  ) {
    return this.admin.assignProjectOwner(actor, id, dto.ownerId);
  }

  @Get('audit')
  audit(@Query() query: ListAdminPageQueryDto) {
    return this.admin.listAudit(query.page ?? 1, query.perPage ?? 30);
  }

  @Get('integrations')
  integrations() {
    return this.admin.getIntegrations();
  }

  @Get('settings')
  settings() {
    return this.admin.getSettings();
  }
}
