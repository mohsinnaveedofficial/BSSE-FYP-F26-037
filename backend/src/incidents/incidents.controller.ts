import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Release } from '../github/entities/release.entity';
import { ProjectsService } from '../projects/projects.service';
import { User } from '../users/entities/user.entity';
import { ListIncidentsQueryDto } from './dto/list-incidents-query.dto';
import { UpdateIncidentStateDto } from './dto/update-incident-state.dto';
import { IncidentsService } from './incidents.service';

@Controller()
export class IncidentsController {
  constructor(
    private readonly incidentsService: IncidentsService,
    private readonly projectsService: ProjectsService,
    @InjectRepository(Release)
    private readonly releasesRepository: Repository<Release>,
  ) {}

  @Get('projects/:id/incidents')
  listForProject(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ListIncidentsQueryDto,
  ) {
    return this.incidentsService.listForProject(
      id,
      user.id,
      query.page ?? 1,
      query.perPage ?? 30,
      query.state,
    );
  }

  /** Stored detection decisions, including checks that did not fire. */
  @Get('projects/:id/detection-checks')
  listChecks(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ListIncidentsQueryDto,
  ) {
    return this.incidentsService.listChecksForProject(
      id,
      user.id,
      query.perPage ?? 30,
      query.githubDeploymentId,
    );
  }

  @Get('incidents/:id')
  findOne(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.incidentsService.findOne(id, user.id);
  }

  @Patch('incidents/:id/state')
  updateState(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateIncidentStateDto,
  ) {
    return this.incidentsService.updateState(
      id,
      user.id,
      dto.state,
      dto.reason,
    );
  }

  @Post('releases/:id/check')
  @HttpCode(HttpStatus.OK)
  async triggerManualCheck(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const release = await this.releasesRepository.findOne({
      where: { id },
      relations: { project: true },
    });

    if (!release || !release.project) {
      throw new NotFoundException('Release not found');
    }

    // Ensure the requesting user owns the project (404 otherwise)
    await this.projectsService.findOne(release.projectId, user.id);

    return this.incidentsService.runDetectionCheck(id, 3, true);
  }
}
