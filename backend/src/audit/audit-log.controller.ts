import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { User } from '../users/entities/user.entity';
import { AuditService } from './audit.service';
import { ListAuditLogQueryDto } from './dto/list-audit-log-query.dto';

@Controller()
export class AuditLogController {
  constructor(private readonly auditService: AuditService) { }

  @Get('projects/:id/audit-log')
  listForProject(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ListAuditLogQueryDto,
  ) {
    return this.auditService.listForProject(
      id,
      user.id,
      query.page ?? 1,
      query.perPage ?? 30,
    );
  }
}
