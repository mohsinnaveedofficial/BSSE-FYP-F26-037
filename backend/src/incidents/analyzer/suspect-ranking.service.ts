import { Injectable } from '@nestjs/common';
import { Commit } from '../../github/entities/commit.entity';
import { RankedSuspect } from '../entities/incident.entity';
import {
  DEFAULT_PATH_MAPPING,
  PathMappingConfig,
  resolveFrameFile,
} from '../stack-trace/frame-resolver';

export interface StackFrame {
  file: string;
  function: string;
  line?: number;
  /** Original source path when a source map resolved the frame. */
  sourceFile?: string;
}

export interface SuspectRankOptions {
  /** Project path mapping (detector config parser.pathMapping, merged with defaults). */
  pathMapping?: PathMappingConfig;
  /**
   * Repository files to resolve frames against. Defaults to every file the
   * candidate commits change, which is all the ranker can know; a frame whose
   * file no candidate changed then resolves to nothing.
   */
  repoFiles?: string[];
}

export interface SuspectRanker {
  rank(
    commits: Commit[],
    topFrames: StackFrame[],
    options?: SuspectRankOptions,
  ): Promise<RankedSuspect[]>;
}

@Injectable()
export class NaiveSuspectRankingService implements SuspectRanker {
  async rank(
    commits: Commit[],
    topFrames: StackFrame[],
    options: SuspectRankOptions = {},
  ): Promise<RankedSuspect[]> {
    if (!commits.length) {
      return [];
    }

    const mapping = options.pathMapping ?? DEFAULT_PATH_MAPPING;
    const repoFiles =
      options.repoFiles ??
      [...new Set(commits.flatMap((c) => (c.files ?? []).map((f) => f.filename)))];
    // Each frame resolves to one repository file, or is reported as ambiguous.
    const resolved = topFrames.map((frame) => ({
      frame,
      result: resolveFrameFile(
        {
          file: frame.file,
          sourceMapped: frame.sourceFile ? { file: frame.sourceFile } : null,
        },
        repoFiles,
        mapping,
      ),
    }));

    const ranked: RankedSuspect[] = [];

    for (let i = 0; i < commits.length; i++) {
      const commit = commits[i];
      let score = 0;
      const matchedFiles: string[] = [];
      const reasons: string[] = [];
      const byName = new Map((commit.files ?? []).map((f) => [f.filename, f]));

      for (const { frame, result } of resolved) {
        const frameFunc = frame.function.toLowerCase();
        if (result.status === 'ambiguous') {
          const touched = result.candidates.filter((f) => byName.has(f));
          if (touched.length) {
            reasons.push(
              `Frame ${frame.file} is ambiguous between ${result.candidates.join(', ')}; not scored`,
            );
          }
          continue;
        }
        if (result.status !== 'matched' || !result.file) continue;
        const file = byName.get(result.file);
        if (!file) continue;

        matchedFiles.push(file.filename);
        score += 50;
        reasons.push(`Modified file ${file.filename} matching error frame`);

        // Function match in diff patch
        if (
          frameFunc &&
          frameFunc !== 'anonymous' &&
          file.patch &&
          file.patch.toLowerCase().includes(frameFunc)
        ) {
          score += 40;
          reasons.push(`Diff includes function ${frame.function}`);
        }
      }

      // If no file matches, fall back to commit recency
      if (score === 0) {
        // Later commits (index 0 is newest) get higher baseline recency score
        score = Math.max(10, 30 - i * 5);
        reasons.push(
          i === 0
            ? 'Latest commit in release (fallback candidate)'
            : 'Commit in release without direct stack-trace match',
        );
      }

      ranked.push({
        sha: commit.sha,
        message: commit.message,
        author: commit.authorName ?? commit.authorEmail ?? null,
        score,
        reason: reasons.join('; '),
        matchedFiles: Array.from(new Set(matchedFiles)),
      });
    }

    // Sort descending by score
    return ranked.sort((a, b) => b.score - a.score);
  }
}
