import { Injectable } from '@nestjs/common';
import { Commit } from '../../github/entities/commit.entity';
import { RankedSuspect } from '../entities/incident.entity';

export interface StackFrame {
  file: string;
  function: string;
  line?: number;
}

export interface SuspectRanker {
  rank(
    commits: Commit[],
    topFrames: StackFrame[],
  ): Promise<RankedSuspect[]>;
}

@Injectable()
export class NaiveSuspectRankingService implements SuspectRanker {
  async rank(
    commits: Commit[],
    topFrames: StackFrame[],
  ): Promise<RankedSuspect[]> {
    if (!commits.length) {
      return [];
    }

    const ranked: RankedSuspect[] = [];

    for (let i = 0; i < commits.length; i++) {
      const commit = commits[i];
      let score = 0;
      const matchedFiles: string[] = [];
      const reasons: string[] = [];

      for (const frame of topFrames) {
        // Normalize frame filename (e.g. orders.controller.ts)
        const frameFilename = frame.file.toLowerCase().split('/').pop() ?? '';
        const frameFunc = frame.function.toLowerCase();

        for (const file of commit.files ?? []) {
          const commitFilename = file.filename.toLowerCase();
          const commitBase = commitFilename.split('/').pop() ?? '';

          // File match
          const fileMatch =
            frameFilename &&
            (commitFilename.includes(frameFilename) ||
              frameFilename.includes(commitBase));

          if (fileMatch) {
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
