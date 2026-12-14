import {
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { User } from '../users/entities/user.entity';
import { OnboardingService } from './onboarding.service';

/** Owner-only. ProjectsService returns 404 for projects the caller does not own. */
@Controller('projects/:id/onboarding')
export class OnboardingController {
  constructor(private readonly onboardingService: OnboardingService) {}

  @Post('preview')
  @HttpCode(HttpStatus.OK)
  preview(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.onboardingService.preview(user, id);
  }

  @Post('pull-request')
  openPullRequest(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.onboardingService.openPullRequest(user, id);
  }
}
