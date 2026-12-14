import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Ip,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { User } from '../../users/entities/user.entity';
import { FixPrService } from './fix-pr.service';

/**
 * Fix-PR attempts. Approval happens on the existing remediation endpoint
 * (POST /remediations/:id/approve, admins only). Every route here is scoped to
 * the caller's projects, and other teams get 404.
 */
@Controller()
export class FixAttemptsController {
  constructor(private readonly fixPr: FixPrService) {}

  @Get('incidents/:id/fix-attempts')
  listForIncident(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.fixPr.listForIncident(id, user.id);
  }

  @Get('fix-attempts/:id')
  findOne(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.fixPr.getForUser(id, user.id);
  }

  @Post('fix-attempts/:id/abandon')
  @HttpCode(HttpStatus.OK)
  abandon(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Ip() ip: string | undefined,
  ) {
    return this.fixPr.abandonByUser(id, user, ip ?? null);
  }
}
