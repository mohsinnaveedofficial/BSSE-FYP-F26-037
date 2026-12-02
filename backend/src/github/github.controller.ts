import { Controller, Get, Query } from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ProjectsService } from '../projects/projects.service';
import { User } from '../users/entities/user.entity';
import { ListGithubReposQueryDto } from './dto/list-github-repos-query.dto';
import { GithubService } from './github.service';
import { GithubRepoListItem } from './github.types';

@Controller('github')
export class GithubController {
  constructor(
    private readonly githubService: GithubService,
    private readonly projectsService: ProjectsService,
  ) { }

  @Get('repos')
  async listRepos(
    @CurrentUser() user: User,
    @Query() query: ListGithubReposQueryDto,
  ): Promise<{
    items: GithubRepoListItem[];
    page: number;
    perPage: number;
  }> {
    const page = query.page ?? 1;
    const perPage = query.perPage ?? 30;
    const [repos, connectedIds] = await Promise.all([
      this.githubService.listUserRepos(user, {
        page,
        perPage,
        search: query.search,
      }),
      this.projectsService.getConnectedRepoIds(user.id),
    ]);

    return {
      items: repos.map((repo) => ({
        ...repo,
        connected: connectedIds.has(repo.id),
      })),
      page,
      perPage,
    };
  }

  @Get('installation')
  installation(@CurrentUser() user: User) {
    return this.githubService.getInstallationStatus(user);
  }
}
