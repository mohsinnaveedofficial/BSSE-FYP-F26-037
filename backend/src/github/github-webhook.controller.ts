import {
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '../users/enums/role.enum';
import { User } from '../users/entities/user.entity';
import { UsersService } from '../users/users.service';
import { ListProjectsQueryDto } from '../projects/dto/list-projects-query.dto';
import { ProjectsService } from '../projects/projects.service';
import { ListWebhookDeliveriesQueryDto } from './dto/list-webhook-deliveries-query.dto';
import { WebhookDeliveryStatus } from './enums/webhook-delivery-status.enum';
import { DeliveryScope, GithubWebhookService } from './github-webhook.service';

@Controller('webhooks/github')
export class GithubWebhookController {
  constructor(
    private readonly webhookService: GithubWebhookService,
    private readonly projectsService: ProjectsService,
    private readonly usersService: UsersService,
  ) { }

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

  /**
   * Deliveries for the caller's workspace, newest first. Optional `status`
   * narrows the list. Platform owners see every delivery.
   */
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @Get('deliveries')
  async list(@CurrentUser() user: User, @Query() query: ListWebhookDeliveriesQueryDto) {
    return this.webhookService.listDeliveries(
      query.page ?? 1,
      query.perPage ?? 30,
      query.status ?? null,
      await this.scopeFor(user),
    );
  }

  /** Same as `deliveries?status=FAILED`. Kept for existing callers. */
  /** Platform owners only: re-queue a failed delivery. */
  @Roles(Role.SUPER_ADMIN)
  @HttpCode(HttpStatus.ACCEPTED)
  @Post('deliveries/:id/retry')
  retry(@Param('id', ParseUUIDPipe) id: string) {
    return this.webhookService.retry(id);
  }

  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @Get('deliveries/failed')
  async listFailed(@CurrentUser() user: User, @Query() query: ListProjectsQueryDto) {
    return this.webhookService.listDeliveries(
      query.page ?? 1,
      query.perPage ?? 30,
      WebhookDeliveryStatus.FAILED,
      await this.scopeFor(user),
    );
  }

  /**
   * Team admins see deliveries for repositories their workspace has connected,
   * plus installation events for the GitHub accounts of the workspace: each
   * member's login and the owner of each connected repository.
   */
  private async scopeFor(user: User): Promise<DeliveryScope | null> {
    if (user.role === Role.SUPER_ADMIN) {
      return null;
    }
    const [repo, members] = await Promise.all([
      this.projectsService.getGithubScope(user.id),
      user.teamId ? this.usersService.findByTeam(user.teamId) : Promise.resolve([]),
    ]);
    const accountLogins = new Set<string>(repo.ownerLogins);
    for (const member of members) {
      if (member.githubLogin) {
        accountLogins.add(member.githubLogin.toLowerCase());
      }
    }
    return { repoIds: repo.repoIds, accountLogins: [...accountLogins] };
  }
}
