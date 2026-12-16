import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Commit } from '../../github/entities/commit.entity';
import { LlmGateway } from '../../llm/llm-gateway.service';
import { Incident } from '../entities/incident.entity';
import { IncidentState } from '../enums/incident-state.enum';
import { buildExplanationEvidence, ExplanationCommit } from './explanation-evidence';
import {
  EXPLANATION_INSTRUCTIONS,
  EXPLANATION_LABEL,
  EXPLANATION_PROMPT_VERSION,
  EXPLANATION_PURPOSE,
  EXPLANATION_SCHEMA,
  ExplanationContent,
  IncidentExplanation,
} from './explanation.types';
import { buildRuleBasedExplanation, validateExplanationContent } from './rule-based-explanation';

export type ExplanationOutcome =
  | { status: 'SKIPPED'; reason: string }
  | { status: 'CACHED' }
  | { status: 'GENERATED'; source: IncidentExplanation['source']; fallbackReason?: string };

/** Open incidents. An explanation is useless once the incident is closed. */
const EXPLAINABLE_STATES = [IncidentState.SUSPECT_FOUND, IncidentState.NOTIFIED];

/**
 * Writes the plain-language "probable cause" for an incident. Runs as a job after
 * the incident reaches SUSPECT_FOUND. Detection and recommendations never read
 * the result, and nothing here can change an incident's state.
 */
@Injectable()
export class IncidentExplanationService {
  private readonly logger = new Logger(IncidentExplanationService.name);

  constructor(
    @InjectRepository(Incident)
    private readonly incidents: Repository<Incident>,
    @InjectRepository(Commit)
    private readonly commits: Repository<Commit>,
    private readonly gateway: LlmGateway,
  ) { }

  async explainIncident(incidentId: string, now: Date = new Date()): Promise<ExplanationOutcome> {
    const incident = await this.incidents.findOne({ where: { id: incidentId } });
    if (!incident) {
      return { status: 'SKIPPED', reason: 'Incident not found' };
    }
    if (!EXPLAINABLE_STATES.includes(incident.state)) {
      return { status: 'SKIPPED', reason: `Incident is ${incident.state}` };
    }

    const evidence = buildExplanationEvidence(incident, await this.loadTopSuspectCommit(incident));

    // Cache: the same incident with the same evidence and prompt version gets the same text.
    // Only a model-written text is cached. A rule-based one is retried, because the model may be back.
    const stored = incident.explanation;
    if (
      stored &&
      stored.source === 'llm' &&
      stored.evidenceHash === evidence.hash &&
      stored.promptVersion === EXPLANATION_PROMPT_VERSION
    ) {
      return { status: 'CACHED' };
    }

    const result = await this.gateway.generate<ExplanationContent>({
      purpose: EXPLANATION_PURPOSE,
      promptVersion: EXPLANATION_PROMPT_VERSION,
      projectId: incident.projectId,
      entity: { type: 'incident', id: incident.id },
      instructions: EXPLANATION_INSTRUCTIONS,
      schema: EXPLANATION_SCHEMA,
      blocks: evidence.blocks,
      validate: validateExplanationContent,
    });

    let explanation: IncidentExplanation;
    if (result.ok) {
      explanation = {
        label: EXPLANATION_LABEL,
        source: 'llm',
        content: result.data,
        model: result.model,
        provider: result.provider,
        promptVersion: EXPLANATION_PROMPT_VERSION,
        evidenceHash: evidence.hash,
        generatedAt: now.toISOString(),
      };
    } else {
      // The quoted fragments in the fallback are data too, so they get the same redaction.
      const redactor = this.gateway.createRedactor();
      explanation = {
        label: EXPLANATION_LABEL,
        source: 'rule_based',
        content: buildRuleBasedExplanation(evidence, (text) => redactor.redact(text)),
        model: null,
        provider: null,
        promptVersion: EXPLANATION_PROMPT_VERSION,
        evidenceHash: evidence.hash,
        generatedAt: now.toISOString(),
        fallbackReason: result.outcome,
      };
      if (result.outcome !== 'unconfigured') {
        this.logger.warn(`Incident ${incident.id}: using the rule-based explanation (${result.outcome})`);
      }
    }

    // A partial update, so a model call that took seconds cannot overwrite a state change made meanwhile.
    await this.incidents.update({ id: incident.id }, { explanation });
    return {
      status: 'GENERATED',
      source: explanation.source,
      fallbackReason: explanation.fallbackReason,
    };
  }

  private async loadTopSuspectCommit(incident: Incident): Promise<ExplanationCommit | null> {
    const top = incident.suspects?.[0];
    if (!top) return null;
    const commit = await this.commits.findOne({ where: { projectId: incident.projectId, sha: top.sha } });
    if (!commit) return null;
    return { sha: commit.sha, message: commit.message, files: commit.files ?? [] };
  }
}
