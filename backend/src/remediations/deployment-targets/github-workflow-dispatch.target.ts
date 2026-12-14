import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { GithubAppService } from '../../github/github-app.service';
import { GithubInstallation } from '../../github/entities/github-installation.entity';
import { DeployTargetType } from '../../projects/enums/deploy-target-type.enum';
import { REMEDIATION_CONFIG } from '../remediations.constants';
import type { RemediationConfig } from '../remediation-config';
import type { DeploymentTarget, RollbackDispatch, RollbackRequest } from './deployment-target';

/**
 * Triggers the project's rollback workflow with `workflow_dispatch`. The
 * workflow receives the previous release's sha as an input (the image tag) and
 * is expected to deploy that image. The resulting deployment reaches OpsIntel
 * through the normal webhook path as a ROLLBACK release.
 *
 * The installation is looked up by the repository owner's login, because the
 * GitHub installation id is only known from webhook payloads.
 */
@Injectable()
export class GitHubWorkflowDispatchTarget implements DeploymentTarget {
  readonly type = DeployTargetType.GITHUB_WORKFLOW;

  constructor(
    private readonly githubApp: GithubAppService,
    @InjectRepository(GithubInstallation)
    private readonly installations: Repository<GithubInstallation>,
    @Inject(REMEDIATION_CONFIG)
    private readonly config: RemediationConfig,
  ) {}

  async rollback(request: RollbackRequest): Promise<RollbackDispatch> {
    const { project, rollbackTo } = request;
    if (!project.rollbackWorkflowFile) {
      throw new Error('Project has no rollbackWorkflowFile configured');
    }
    const owner = project.githubRepoFullName.split('/')[0];
    const installation = await this.installations.findOne({
      where: { accountLogin: owner, suspendedAt: IsNull(), deletedAt: IsNull() },
    });
    if (!installation) {
      throw new Error(`No active GitHub App installation for ${owner}`);
    }
    await this.githubApp.dispatchWorkflow(
      installation.installationId,
      project.githubRepoFullName,
      project.rollbackWorkflowFile,
      project.defaultBranch,
      { [this.config.github.imageInput]: rollbackTo.sha },
    );
    return { mode: 'ASYNC_RELEASE' };
  }
}
