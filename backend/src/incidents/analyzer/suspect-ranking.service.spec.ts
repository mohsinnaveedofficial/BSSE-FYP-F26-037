import { NaiveSuspectRankingService } from './suspect-ranking.service';
import { Commit } from '../../github/entities/commit.entity';
import { mergePathMapping } from '../stack-trace/frame-resolver';

describe('NaiveSuspectRankingService', () => {
  let ranker: NaiveSuspectRankingService;

  beforeEach(() => {
    ranker = new NaiveSuspectRankingService();
  });

  it('ranks commit matching both file and function highest', async () => {
    const commits: Commit[] = [
      {
        id: 'c1',
        projectId: 'p1',
        sha: 'sha-latest-unrelated',
        message: 'docs: update readme',
        authorName: 'Alice',
        authorEmail: 'alice@example.com',
        authoredAt: new Date('2026-01-02T10:00:00Z'),
        createdAt: new Date(),
        updatedAt: new Date(),
        htmlUrl: null,
        project: null as any,
        files: [
          {
            filename: 'README.md',
            status: 'modified',
            patch: '+ new docs',
            truncated: false,
          },
        ],
      },
      {
        id: 'c2',
        projectId: 'p1',
        sha: 'sha-buggy-commit',
        message: 'feat: add order notes lookup',
        authorName: 'Bob',
        authorEmail: 'bob@example.com',
        authoredAt: new Date('2026-01-01T10:00:00Z'),
        createdAt: new Date(),
        updatedAt: new Date(),
        htmlUrl: null,
        project: null as any,
        files: [
          {
            filename: 'src/orders/orders.controller.ts',
            status: 'modified',
            patch: '@@ findOne() {\n+ const notes = order.metadata.notes;',
            truncated: false,
          },
        ],
      },
    ];

    const topFrames = [
      {
        file: 'orders.controller.ts',
        function: 'findOne',
        line: 32,
      },
    ];

    const ranked = await ranker.rank(commits, topFrames);

    expect(ranked).toHaveLength(2);
    // sha-buggy-commit should be ranked top with highest score
    expect(ranked[0].sha).toBe('sha-buggy-commit');
    expect(ranked[0].score).toBeGreaterThan(ranked[1].score);
    expect(ranked[0].matchedFiles).toContain('src/orders/orders.controller.ts');
    expect(ranked[0].reason).toContain('Modified file');
    expect(ranked[0].reason).toContain('Diff includes function findOne');
  });

  const commitWith = (sha: string, filename: string, authoredAt: string): Commit => ({
    id: sha,
    projectId: 'p1',
    sha,
    message: `change ${filename}`,
    authorName: 'Dev',
    authorEmail: 'dev@example.com',
    authoredAt: new Date(authoredAt),
    createdAt: new Date(),
    updatedAt: new Date(),
    htmlUrl: null,
    project: null as any,
    files: [{ filename, status: 'modified', patch: '@@ -1 +1 @@\n-a\n+b', truncated: false }],
  });

  it('matches a compiled dist/*.js frame to the .ts file in the diff', async () => {
    const commits = [
      commitWith('newest-docs', 'CHANGELOG.md', '2026-01-03T00:00:00Z'),
      commitWith('culprit', 'src/orders/orders.controller.ts', '2026-01-02T00:00:00Z'),
    ];
    const ranked = await ranker.rank(commits, [
      { file: '/app/dist/orders/orders.controller.js', function: 'OrdersController.findOne', line: 35 },
    ]);
    expect(ranked[0].sha).toBe('culprit');
    expect(ranked[0].score).toBe(50);
    expect(ranked[0].matchedFiles).toEqual(['src/orders/orders.controller.ts']);
  });

  it('does not score an ambiguous frame, and says so', async () => {
    const commits = [
      commitWith('a', 'src/orders/orders.controller.ts', '2026-01-03T00:00:00Z'),
      commitWith('b', 'orders/orders.controller.ts', '2026-01-02T00:00:00Z'),
    ];
    const ranked = await ranker.rank(commits, [
      { file: '/app/dist/orders/orders.controller.js', function: 'findOne' },
    ]);
    expect(ranked.map((r) => r.score)).toEqual([30, 25]); // recency fallback only
    expect(ranked[0].reason).toContain('is ambiguous between orders/orders.controller.ts, src/orders/orders.controller.ts');
  });

  it('applies the project path mapping', async () => {
    const commits = [
      commitWith('newest', 'README.md', '2026-01-03T00:00:00Z'),
      commitWith('culprit', 'source/a.ts', '2026-01-02T00:00:00Z'),
    ];
    const frames = [{ file: '/app/compiled/a.js', function: 'run' }];
    expect((await ranker.rank(commits, frames))[0].sha).toBe('culprit'); // basename fallback
    const ranked = await ranker.rank(commits, frames, {
      pathMapping: mergePathMapping({ outputDirs: { compiled: ['source'] } }),
      repoFiles: ['README.md', 'source/a.ts', 'other/a.ts'],
    });
    expect(ranked[0].sha).toBe('culprit');
    expect(ranked[0].matchedFiles).toEqual(['source/a.ts']);
  });

  it('falls back to latest commit when no commits match stack frame', async () => {
    const commits: Commit[] = [
      {
        id: 'c1',
        projectId: 'p1',
        sha: 'sha-latest',
        message: 'fix: something else',
        authorName: 'Alice',
        authorEmail: 'alice@example.com',
        authoredAt: new Date('2026-01-02T10:00:00Z'),
        createdAt: new Date(),
        updatedAt: new Date(),
        htmlUrl: null,
        project: null as any,
        files: [{ filename: 'utils/math.ts', status: 'modified', patch: '', truncated: false }],
      },
      {
        id: 'c2',
        projectId: 'p1',
        sha: 'sha-older',
        message: 'refactor: styles',
        authorName: 'Bob',
        authorEmail: 'bob@example.com',
        authoredAt: new Date('2026-01-01T10:00:00Z'),
        createdAt: new Date(),
        updatedAt: new Date(),
        htmlUrl: null,
        project: null as any,
        files: [{ filename: 'styles.css', status: 'modified', patch: '', truncated: false }],
      },
    ];

    const topFrames = [{ file: 'missing.ts', function: 'notFound' }];
    const ranked = await ranker.rank(commits, topFrames);

    expect(ranked[0].sha).toBe('sha-latest');
    expect(ranked[0].reason).toContain('Latest commit in release');
  });
});
