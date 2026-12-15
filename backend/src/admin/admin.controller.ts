import { Controller, Get, Query } from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '../users/enums/role.enum';
import { AdminService } from './admin.service';
import { ListAdminPageQueryDto } from './dto/list-admin-page-query.dto';

/**
 * Platform-wide data for super admins. Every route is refused for team admins and
 * members. Platform owners have no workspace, so these routes never scope by team.
 */
@Controller('admin')
@Roles(Role.SUPER_ADMIN)
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get('overview')
  overview() {
    return this.admin.getOverview();
  }

  @Get('workspaces')
  workspaces(@Query() query: ListAdminPageQueryDto) {
    return this.admin.listWorkspaces(query.page ?? 1, query.perPage ?? 30);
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
