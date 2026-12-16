import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Ip,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { User } from '../users/entities/user.entity';
import { Role } from '../users/enums/role.enum';
import { CreateRemediationDto } from './dto/create-remediation.dto';
import { DecideRemediationDto } from './dto/decide-remediation.dto';
import { ListRemediationsQueryDto } from './dto/list-remediations-query.dto';
import { RemediationsService } from './remediations.service';

/**
 * Members can request a rollback or notify action. Only admins and super
 * admins can approve or reject. Every route is scoped to the caller's projects,
 * and other teams get 404.
 */
@Controller()
export class RemediationsController {
  constructor(private readonly remediations: RemediationsService) {}

  @Get('approvals')
  listApprovals(@CurrentUser() user: User, @Query() query: ListRemediationsQueryDto) {
    return this.remediations.listForUser(user.id, query);
  }

  @Get('incidents/:id/remediations')
  listForIncident(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.remediations.listForIncident(id, user.id);
  }

  @Post('incidents/:id/remediations')
  request(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateRemediationDto,
    @Ip() ip: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ) {
    return this.remediations.requestForIncident({
      incidentId: id,
      user,
      dto,
      ip: ip ?? null,
      idempotencyKey: idempotencyKey ?? null,
    });
  }

  @Post('remediations/:id/approve')
  @Roles(Role.ADMIN)
  @HttpCode(HttpStatus.OK)
  approve(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DecideRemediationDto,
    @Ip() ip: string | undefined,
  ) {
    return this.remediations.approve(id, user, dto, ip ?? null);
  }

  @Post('remediations/:id/reject')
  @Roles(Role.ADMIN)
  @HttpCode(HttpStatus.OK)
  reject(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DecideRemediationDto,
    @Ip() ip: string | undefined,
  ) {
    return this.remediations.reject(id, user, dto, ip ?? null);
  }
}
