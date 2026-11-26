import { NaiveSuspectRankingService } from './suspect-ranking.service';
import { Commit } from '../../github/entities/commit.entity';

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
