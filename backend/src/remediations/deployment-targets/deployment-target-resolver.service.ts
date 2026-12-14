import { Inject, Injectable } from '@nestjs/common';
import { Project } from '../../projects/entities/project.entity';
import { DeployTargetType } from '../../projects/enums/deploy-target-type.enum';
import { REMEDIATION_CONFIG } from '../remediations.constants';
import type { RemediationConfig } from '../remediation-config';
import { GitHubWorkflowDispatchTarget } from './github-workflow-dispatch.target';
import { LocalComposeTarget } from './local-compose.target';
import type { DeploymentTarget } from './deployment-target';

/** Picks the deploy target for a project. Null means rollbacks are not possible for it. */
@Injectable()
export class DeploymentTargetResolver {
  constructor(
    private readonly githubWorkflow: GitHubWorkflowDispatchTarget,
    private readonly localCompose: LocalComposeTarget,
    @Inject(REMEDIATION_CONFIG)
    private readonly config: RemediationConfig,
  ) {}

  resolve(project: Pick<Project, 'deployTargetType' | 'rollbackWorkflowFile'>): DeploymentTarget | null {
    if (project.deployTargetType === DeployTargetType.GITHUB_WORKFLOW) {
      return project.rollbackWorkflowFile ? this.githubWorkflow : null;
    }
    if (project.deployTargetType === DeployTargetType.LOCAL_COMPOSE) {
      return this.config.localCompose.enabled ? this.localCompose : null;
    }
    return null;
  }
}
