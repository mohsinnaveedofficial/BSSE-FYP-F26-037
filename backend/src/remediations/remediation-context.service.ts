import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, LessThan, MoreThan, Not, Repository } from 'typeorm';
import { Incident } from '../incidents/entities/incident.entity';
import { IncidentState } from '../incidents/enums/incident-state.enum';
import { Release } from '../github/entities/release.entity';
import { Project } from '../projects/entities/project.entity';
import { DeploymentTargetResolver } from './deployment-targets/deployment-target-resolver.service';
import { Remediation } from './entities/remediation.entity';
import { RemediationType, STARTED_ROLLBACK_STATUSES, RemediationStatus } from './enums/remediation.enums';
import { REMEDIATION_CONFIG } from './remediations.constants';
import type { RemediationConfig } from './remediation-config';
import type { RollbackSafetyContext } from './rules/rollback-safety';

export interface RollbackContextBundle {
  ctx: RollbackSafetyContext;
  /** Earlier successful release in the same environment, or null. */
  rollbackTo: Release | null;
}

const CLOSED_INCIDENT_STATES = [IncidentState.RESOLVED, IncidentState.DISMISSED];

/**
 * Gathers the facts the rollback rules need from storage. Used at
 * recommendation, request, approval and immediately before execution, so every
 * check reads current state.
 */
@Injectable()
export class RemediationContextService {
  constructor(
    @InjectRepository(Release)
    private readonly releases: Repository<Release>,
    @InjectRepository(Incident)
    private readonly incidents: Repository<Incident>,
    @InjectRepository(Remediation)
    private readonly remediations: Repository<Remediation>,
    private readonly targets: DeploymentTargetResolver,
    @Inject(REMEDIATION_CONFIG)
    private readonly config: RemediationConfig,
  ) { }

  async buildRollbackContext(params: {
    incident: Incident;
    release: Release;
    project: Project;
    /** The remediation being checked, excluded from its own counts. */
    remediationId?: string | null;
    now: Date;
  }): Promise<RollbackContextBundle> {
    const { incident, release, project, now } = params;
    const remediationId = params.remediationId ?? null;
    const environment = release.environment ?? IsNull();

    const rollbackTo = await this.releases.findOne({
      where: {
        projectId: project.id,
        environment,
        status: 'success',
        statusOccurredAt: LessThan(release.statusOccurredAt),
        id: Not(release.id),
      },
      order: { statusOccurredAt: 'DESC' },
    });

    const newerSuccessCount = await this.releases.count({
      where: {
        projectId: project.id,
        environment,
        status: 'success',
        statusOccurredAt: MoreThan(release.statusOccurredAt),
        id: Not(release.id),
      },
    });

    let rollbackToWasRolledBackFrom = false;
    let rollbackToHasOpenIncident = false;
    if (rollbackTo) {
      rollbackToWasRolledBackFrom =
        (await this.remediations.count({
          where: {
            type: RemediationType.ROLLBACK,
            targetReleaseId: rollbackTo.id,
            status: In([RemediationStatus.EXECUTING, RemediationStatus.SUCCEEDED]),
          },
        })) > 0;
      rollbackToHasOpenIncident =
        (await this.incidents.count({
          where: { releaseId: rollbackTo.id, state: Not(In(CLOSED_INCIDENT_STATES)) },
        })) > 0;
    }

    const windowStart = new Date(now.getTime() - this.config.rollbackWindowMinutes * 60_000);
    const recentRollbacks = await this.remediations.find({
      where: {
        projectId: project.id,
        type: RemediationType.ROLLBACK,
        status: In([...STARTED_ROLLBACK_STATUSES]),
        executionStartedAt: MoreThan(windowStart),
      },
      select: { id: true },
    });
    const rollbacksInWindow = recentRollbacks.filter((r) => r.id !== remediationId).length;

    const sameIncidentRollbacks = await this.remediations.count({
      where: {
        incidentId: incident.id,
        type: RemediationType.ROLLBACK,
        status: In([...STARTED_ROLLBACK_STATUSES]),
        ...(remediationId ? { id: Not(remediationId) } : {}),
      },
    });

    const causeVerdict = incident.evidence?.causeHints?.verdict ?? null;

    return {
      rollbackTo,
      ctx: {
        incidentOpen: !CLOSED_INCIDENT_STATES.includes(incident.state),
        causeVerdict,
        badRelease: { id: release.id, hasMigration: release.hasMigration },
        rollbackTo: rollbackTo ? { id: rollbackTo.id } : null,
        newerSuccessReleaseExists: newerSuccessCount > 0,
        rollbackToWasRolledBackFrom,
        rollbackToHasOpenIncident,
        rollbacksInWindow,
        maxRollbacksPerWindow: this.config.rollbackMaxPerWindow,
        secondRollbackForIncident: sameIncidentRollbacks > 0,
        hasHealthUrl: Boolean(project.healthUrl),
        hasDeployTarget: this.targets.resolve(project) !== null,
      },
    };
  }

}
