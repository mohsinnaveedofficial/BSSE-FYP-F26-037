import {
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '../users/enums/role.enum';
import { ListProjectsQueryDto } from '../projects/dto/list-projects-query.dto';
import { GithubWebhookService } from './github-webhook.service';

@Controller('webhooks/github')
export class GithubWebhookController {
  constructor(private readonly webhookService: GithubWebhookService) {}

  @Public()
  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  async receive(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-hub-signature-256') signature?: string,
    @Headers('x-github-delivery') deliveryId?: string,
    @Headers('x-github-event') event?: string,
  ): Promise<{ accepted: true }> {
    await this.webhookService.accept(req.rawBody, {
      signature,
      deliveryId,
      event,
    });
    return { accepted: true };
  }

  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @Get('deliveries/failed')
  listFailed(@Query() query: ListProjectsQueryDto) {
    return this.webhookService.listFailed(query.page ?? 1, query.perPage ?? 30);
  }
}
