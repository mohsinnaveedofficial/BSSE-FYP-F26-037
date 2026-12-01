import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { readFileSync, statSync } from 'fs';
import {
  DeepPartial,
  DetectorConfig,
  resolveDetectorConfig,
  validateDetectorConfig,
} from './detector-config';
import { validateTemplates } from './signal-queries';

export interface ProjectRef {
  id: string;
  githubRepoFullName?: string;
}

export interface ResolvedProjectConfig {
  config: DetectorConfig;
  /** Why overrides were ignored, if they were. */
  warnings: string[];
}

/**
 * Resolves the effective detector config for a project:
 *
 *   defaults < legacy env vars < DETECTOR_CONFIG_JSON < project overrides
 *
 * Project overrides come from DETECTOR_PROJECT_CONFIG_FILE (path to a JSON
 * file) or DETECTOR_PROJECT_CONFIG_JSON, keyed by "*", then the GitHub
 * "owner/repo" name, then the project id (later keys win). No database
 * column is needed, so no migration. Invalid overrides are rejected as a
 * whole for that project and reported in `warnings`; detection then continues
 * with the defaults rather than stopping.
 */
@Injectable()
export class DetectorConfigService {
  private readonly logger = new Logger(DetectorConfigService.name);
  private fileCache: { path: string; mtimeMs: number; value: Record<string, unknown> } | null =
    null;

  constructor(private readonly configService: ConfigService) { }

  forProject(project: ProjectRef): ResolvedProjectConfig {
    const warnings: string[] = [];
    const base = [this.legacyEnvOverrides(), this.jsonEnv('DETECTOR_CONFIG_JSON', warnings)];
    const projectLayer = this.projectOverrides(project, warnings);

    const withProject = resolveDetectorConfig(...base, projectLayer);
    const problems = [
      ...validateDetectorConfig(withProject),
      ...validateTemplates(withProject.queries),
    ];
    if (problems.length) {
      warnings.push(`invalid detector overrides ignored: ${problems.join('; ')}`);
      this.logger.warn(
        `Project ${project.id}: invalid detector config (${problems.join('; ')}); using defaults`,
      );
      const fallback = resolveDetectorConfig();
      return { config: fallback, warnings };
    }
    return { config: withProject, warnings };
  }

  /** Env vars that predate the detection layer keep working. */
  private legacyEnvOverrides(): DeepPartial<DetectorConfig> {
    const num = (key: string): number | undefined => {
      const raw = this.configService.get<string | number>(key);
      if (raw === undefined || raw === null || raw === '') return undefined;
      const parsed = Number(raw);
      return Number.isFinite(parsed) ? parsed : undefined;
    };
    const bool = (key: string): boolean | undefined => {
      const raw = this.configService.get<string | boolean>(key);
      if (raw === undefined || raw === null || raw === '') return undefined;
      return String(raw).toLowerCase() === 'true';
    };
    const guards: DeepPartial<DetectorConfig['guards']> = {};
    const minTraffic = num('DETECTOR_MIN_TRAFFIC');
    if (minTraffic !== undefined) guards.minRequests = minTraffic;
    const minAbs = num('DETECTOR_MIN_ABSOLUTE_INCREASE');
    if (minAbs !== undefined) guards.minAbsoluteIncrease = minAbs;
    const ratio = num('DETECTOR_RATE_RATIO_THRESHOLD');
    if (ratio !== undefined) guards.minRelativeIncrease = ratio;

    const windows: DeepPartial<DetectorConfig['windows']> = {};
    const fast = num('INCIDENT_INITIAL_WINDOW_MINUTES');
    if (fast !== undefined) windows.fastMinutes = fast;
    const slow = num('INCIDENT_LONG_WINDOW_MINUTES');
    if (slow !== undefined) windows.slowMinutes = slow;

    const monitor: DeepPartial<DetectorConfig['monitor']> = {};
    const enabled = bool('DETECTOR_MONITOR_ENABLED');
    if (enabled !== undefined) monitor.enabled = enabled;
    const interval = num('DETECTOR_MONITOR_INTERVAL_MINUTES');
    if (interval !== undefined) monitor.intervalMinutes = interval;

    return { guards, windows, monitor };
  }

  private jsonEnv(key: string, warnings: string[]): DeepPartial<DetectorConfig> | undefined {
    const raw = this.configService.get<string>(key);
    if (!raw) return undefined;
    try {
      return JSON.parse(raw) as DeepPartial<DetectorConfig>;
    } catch (error) {
      warnings.push(`${key} is not valid JSON: ${errMsg(error)}`);
      return undefined;
    }
  }

  private projectOverrides(
    project: ProjectRef,
    warnings: string[],
  ): DeepPartial<DetectorConfig> | undefined {
    const all = this.loadProjectFile(warnings) ?? this.jsonRecord('DETECTOR_PROJECT_CONFIG_JSON', warnings);
    if (!all) return undefined;
    const layers = ['*', project.githubRepoFullName, project.id]
      .filter((k): k is string => !!k)
      .map((k) => all[k] as DeepPartial<DetectorConfig> | undefined)
      .filter((v): v is DeepPartial<DetectorConfig> => !!v && typeof v === 'object');
    return layers.length ? mergeLayers(layers) : undefined;
  }

  private jsonRecord(key: string, warnings: string[]): Record<string, unknown> | null {
    const raw = this.configService.get<string>(key);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch (error) {
      warnings.push(`${key} is not valid JSON: ${errMsg(error)}`);
      return null;
    }
  }

  private loadProjectFile(warnings: string[]): Record<string, unknown> | null {
    const path = this.configService.get<string>('DETECTOR_PROJECT_CONFIG_FILE');
    if (!path) return null;
    try {
      const mtimeMs = statSync(path).mtimeMs;
      if (this.fileCache?.path === path && this.fileCache.mtimeMs === mtimeMs) {
        return this.fileCache.value;
      }
      const value = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
      this.fileCache = { path, mtimeMs, value };
      return value;
    } catch (error) {
      warnings.push(`DETECTOR_PROJECT_CONFIG_FILE unreadable: ${errMsg(error)}`);
      return null;
    }
  }
}

function mergeLayers(layers: Array<DeepPartial<DetectorConfig>>): DeepPartial<DetectorConfig> {
  // Merge by resolving against an empty base: later layers win key by key.
  const merged = {} as Record<string, unknown>;
  for (const layer of layers) deepAssign(merged, layer as Record<string, unknown>);
  return merged as DeepPartial<DetectorConfig>;
}

function deepAssign(target: Record<string, unknown>, source: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(source)) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const existing = target[key];
      const next =
        existing && typeof existing === 'object' && !Array.isArray(existing)
          ? (existing as Record<string, unknown>)
          : {};
      target[key] = next;
      deepAssign(next, value as Record<string, unknown>);
    } else {
      target[key] = value;
    }
  }
}

function errMsg(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
