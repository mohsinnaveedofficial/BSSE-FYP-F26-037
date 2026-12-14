import { Inject, Injectable } from '@nestjs/common';
import { DeployTargetType } from '../../projects/enums/deploy-target-type.enum';
import { COMMAND_RUNNER, REMEDIATION_CONFIG } from '../remediations.constants';
import type { RemediationConfig } from '../remediation-config';
import type { CommandRunner } from './command-runner';
import type { DeploymentTarget, RollbackDispatch, RollbackRequest } from './deployment-target';

/** A git sha or short sha. Anything else is refused before it reaches a command. */
const IMAGE_TAG_PATTERN = /^[0-9a-f]{7,40}$/i;

export const LOCAL_COMPOSE_TIMEOUT_MS = 10 * 60 * 1000;

/**
 * Demo and benchmark target. Redeploys one compose service with the previous
 * image tag. Disabled unless LOCAL_COMPOSE_ROLLBACK_ENABLED=true, so a
 * production process cannot run docker by accident.
 */
@Injectable()
export class LocalComposeTarget implements DeploymentTarget {
  readonly type = DeployTargetType.LOCAL_COMPOSE;

  constructor(
    @Inject(REMEDIATION_CONFIG)
    private readonly config: RemediationConfig,
    @Inject(COMMAND_RUNNER)
    private readonly runner: CommandRunner,
  ) {}

  async rollback(request: RollbackRequest): Promise<RollbackDispatch> {
    const { enabled, file, service, imageTagVariable } = this.config.localCompose;
    if (!enabled) {
      throw new Error('Local compose rollbacks are disabled (LOCAL_COMPOSE_ROLLBACK_ENABLED is not true)');
    }
    if (!file || !service) {
      throw new Error('LOCAL_COMPOSE_FILE and LOCAL_COMPOSE_SERVICE must both be set');
    }
    const tag = request.rollbackTo.sha;
    if (!IMAGE_TAG_PATTERN.test(tag)) {
      throw new Error('Refusing to deploy a release with a non-hex sha');
    }
    await this.runner.run(
      'docker',
      ['compose', '-f', file, 'up', '-d', '--no-deps', service],
      {
        env: { ...process.env, [imageTagVariable]: tag },
        timeoutMs: LOCAL_COMPOSE_TIMEOUT_MS,
      },
    );
    return { mode: 'SYNC' };
  }
}
