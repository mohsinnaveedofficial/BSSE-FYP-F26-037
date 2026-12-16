import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { CommitIngestionService } from '../github/commit-ingestion.service';
import { ReleaseIngestionService } from '../github/release-ingestion.service';
import { GithubService } from '../github/github.service';
import { User } from '../users/entities/user.entity';
import { Role } from '../users/enums/role.enum';
import { CreateProjectDto } from './dto/create-project.dto';
import { ListProjectsQueryDto } from './dto/list-projects-query.dto';
import { UpdateProjectDto } from './dto/update-project.dto';
import { ProjectsService } from './projects.service';

@Controller('projects')
export class ProjectsController {
  constructor(
    private readonly projectsService: ProjectsService,
    private readonly commitIngestionService: CommitIngestionService,
    private readonly releaseIngestionService: ReleaseIngestionService,
    private readonly githubService: GithubService,
  ) { }

  @Post()
  async create(@CurrentUser() user: User, @Body() dto: CreateProjectDto) {
    // Platform owners run the instance, not a workspace. Refuse before any GitHub call.
    if (user.role === Role.SUPER_ADMIN) {
      throw new ForbiddenException('Platform admins cannot connect repositories');
    }
    const repo = await this.githubService.getRepo(user, dto.githubRepoFullName);
    return this.projectsService.create(user, dto, {
      id: repo.id,
      name: repo.name,
      full_name: repo.full_name,
      default_branch: repo.default_branch,
      private: repo.private,
    });
  }

  @Get()
  findAll(@CurrentUser() user: User, @Query() query: ListProjectsQueryDto) {
    return this.projectsService.findAll(user.id, query);
  }

  @Get(':id')
  findOne(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.projectsService.findOne(id, user.id);
  }

  @Get(':id/commits')
  listCommits(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ListProjectsQueryDto,
  ) {
    return this.commitIngestionService.listForProject(
      id,
      user.id,
      query.page ?? 1,
      query.perPage ?? 30,
    );
  }

  @Get(':id/releases')
  listReleases(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ListProjectsQueryDto,
  ) {
    return this.releaseIngestionService.listForProject(
      id,
      user.id,
      query.page ?? 1,
      query.perPage ?? 30,
    );
  }

  @Patch(':id')
  update(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProjectDto,
  ) {
    return this.projectsService.update(id, user.id, dto, user.role);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.projectsService.remove(id, user.id);
  }
}
