import { Release } from '../../github/entities/release.entity';
import { Project } from '../../projects/entities/project.entity';
import { DeployTargetType } from '../../projects/enums/deploy-target-type.enum';

export interface RollbackRequest {
  project: Project;
  /** The release that went bad. */
  badRelease: Release;
  /** The earlier successful release to redeploy. */
  rollbackTo: Release;
  remediationId: string;
}

/**
 * - ASYNC_RELEASE: the target dispatched a deployment. The result arrives later
 *   through the GitHub webhook as a ROLLBACK release, and the executor waits for it.
 * - SYNC: the target finished the deploy itself. The executor records the ROLLBACK release.
 */
export type RollbackDispatch = { mode: 'ASYNC_RELEASE' } | { mode: 'SYNC' };

/**
 * How a rollback reaches the environment. Implementations must not interpret
 * shell text: arguments are passed as arrays, and image tags are validated.
 */
export interface DeploymentTarget {
  readonly type: DeployTargetType;
  rollback(request: RollbackRequest): Promise<RollbackDispatch>;
}
