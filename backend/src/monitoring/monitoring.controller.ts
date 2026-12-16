import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '../users/enums/role.enum';
import { User } from '../users/entities/user.entity';
import { ErrorLogsQueryDto } from './dto/error-logs-query.dto';
import { MetricsQueryDto } from './dto/metrics-query.dto';
import { MonitoringService } from './monitoring.service';
import { SystemStatusService } from './system-status.service';

/**
 * Monitoring for the caller's projects (other teams get 404), and platform
 * health for super admins only.
 */
@Controller()
export class MonitoringController {
  constructor(
    private readonly monitoring: MonitoringService,
    private readonly systemStatus: SystemStatusService,
  ) {}

  @Get('projects/:id/metrics')
  metrics(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: MetricsQueryDto,
  ) {
    return this.monitoring.getMetrics(user.id, id, query.range);
  }

  @Get('projects/:id/logs/errors')
  errorLogs(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ErrorLogsQueryDto,
  ) {
    return this.monitoring.getErrorLogs(user.id, id, query.limit);
  }

  @Get('admin/system-status')
  @Roles(Role.SUPER_ADMIN)
  status() {
    return this.systemStatus.check();
  }
}
