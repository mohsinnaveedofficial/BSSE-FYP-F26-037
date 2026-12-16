import { redactSecrets, summarizeJobLog } from './failure-summary';

describe('summarizeJobLog', () => {
  it('strips GitHub timestamps and ANSI colour codes', () => {
    const log = [
      '2026-01-02T10:00:00.1234567Z \u001b[31mERROR\u001b[0m: database is down',
    ].join('\n');
    expect(summarizeJobLog(log)).toBe('ERROR: database is down');
  });

  it('keeps only the error lines, so later cleanup output is left out', () => {
    const lines = Array.from({ length: 30 }, (_, i) => `2026-01-02T10:00:00Z step ${i}`);
    lines[20] = '2026-01-02T10:00:00Z ##[error]Process completed with exit code 1.';
    lines[25] = '2026-01-02T10:00:00Z Post job cleanup.';
    const summary = summarizeJobLog(lines.join('\n'), 5);
    expect(summary).toBe('Process completed with exit code 1.');
    expect(summary).not.toContain('Post job cleanup');
  });

  it('scopes to the failing step: passing steps and later steps are left out', () => {
    const log = [
      '##[group]Run npm run lint',
      'lint: 0 problems',
      '##[group]Run npm run build',
      'Error: Cannot find module "@nestjs/terminus"',
      'npm ERR! code ELIFECYCLE',
      '##[group]Run docker/build-push-action@v5',
      'pushing layers',
      '##[group]Post job cleanup',
      'cleaning up',
    ].join('\n');
    const summary = summarizeJobLog(log);
    expect(summary.split('\n')).toEqual([
      'Error: Cannot find module "@nestjs/terminus"',
      'npm ERR! code ELIFECYCLE',
    ]);
    expect(summary).not.toContain('lint: 0 problems');
    expect(summary).not.toContain('pushing layers');
  });

  it('falls back to the last lines when nothing looks like an error', () => {
    const log = ['a', 'b', 'c', 'd'].join('\n');
    expect(summarizeJobLog(log, 2)).toBe('c\nd');
  });

  it('caps the output length', () => {
    const log = 'error ' + 'x'.repeat(5000);
    expect(summarizeJobLog(log, 15, 100)).toHaveLength(100);
  });

  it('returns an empty string for an empty log', () => {
    expect(summarizeJobLog('\n\n')).toBe('');
  });

  it('redacts secrets in the excerpt', () => {
    const log = 'error: clone failed for https://x-access-token:ghs_abcdefghijklmnopqrstuvwxyz0123@github.com/acme/x.git';
    const summary = summarizeJobLog(log);
    expect(summary).not.toContain('ghs_abcdefghijklmnopqrstuvwxyz0123');
    expect(summary).toContain('[REDACTED]');
  });
});

describe('redactSecrets', () => {
  it.each<[string, string, string]>([
    ['a Bearer token', 'Authorization: Bearer abc.def.ghi-123456', 'abc.def.ghi-123456'],
    ['a GitHub personal token', 'token ghp_abcdefghijklmnopqrstuvwxyz0123456789', 'ghp_abcdefghijklmnopqrstuvwxyz0123456789'],
    ['a GitHub app token', 'using ghs_abcdefghijklmnopqrstuvwxyz0123', 'ghs_abcdefghijklmnopqrstuvwxyz0123'],
    ['a fine-grained PAT', 'github_pat_11ABCDEFG0123456789_abcdefghijklmnop', 'github_pat_11ABCDEFG0123456789_abcdefghijklmnop'],
    ['a Slack token', 'xoxb-1234567890-abcdefghij', 'xoxb-1234567890-abcdefghij'],
    ['an AWS access key id', 'key AKIAABCDEFGHIJKLMNOP used', 'AKIAABCDEFGHIJKLMNOP'],
    ['URL credentials', 'git clone https://deploy:hunter2pass@example.test/repo.git', 'hunter2pass'],
    ['a key=value secret', 'API_KEY=sk_live_supersecret123 ran', 'sk_live_supersecret123'],
    ['a quoted JSON password', '{"password": "correct-horse-battery"}', 'correct-horse-battery'],
    ['a client secret', 'client_secret: abc123secretvalue', 'abc123secretvalue'],
  ])('removes %s', (_label, input, secret) => {
    const out = redactSecrets(input);
    expect(out).not.toContain(secret);
    expect(out).toContain('[REDACTED');
  });

  it('keeps the key name so the line stays readable', () => {
    expect(redactSecrets('GITHUB_TOKEN=abc123xyz')).toBe('GITHUB_TOKEN=[REDACTED]');
  });

  it('removes private key blocks', () => {
    const pem = '-----BEGIN RSA PRIVATE KEY-----\nMIIBOgIBAAJBAKj\n-----END RSA PRIVATE KEY-----';
    expect(redactSecrets(pem)).toBe('[REDACTED PRIVATE KEY]');
  });

  it('leaves ordinary error text alone', () => {
    const text = 'Error: Cannot find module "@nestjs/terminus" (exit code 1)';
    expect(redactSecrets(text)).toBe(text);
  });
});
