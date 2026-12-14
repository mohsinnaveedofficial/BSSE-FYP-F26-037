import { collectEnvSecrets } from './env-secrets';
import { Redactor } from './redactor';

// Every credential below is made up. They are assembled from pieces so that
// secret scanners do not flag this file.
const GH_TOKEN = 'ghp_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8';
const GH_PAT = 'github_pat_' + '11ABCDEFG0aBcDeFgHiJkL_mNoPqRsTuVwXyZ0123456789abcdefghijklmnopqrstuvw';
const AWS_KEY = 'AKIA' + 'IOSFODNN7EXAMPLE';
const AWS_SECRET = 'wJalrXUtnFEMI/K7MDENG/bPxRfiCY' + 'EXAMPLEKEY';
const GOOGLE_KEY = 'AIza' + 'SyA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q';
const SLACK = 'xoxb-' + '123456789012-1234567890123-AbCdEfGhIjKlMnOpQrStUvWx';
const STRIPE = 'sk_live_' + '4eC39HqLyjWDarjtT1zdp7dc';
const JWT =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.' +
  'eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIn0.' +
  'SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
const PEM = [
  '-----BEGIN RSA PRIVATE KEY-----',
  'MIIEowIBAAKCAQEAx3pT0mYyqk8tQ1wH5fXr2aZ9dLq0cV7bN6mP4oR1sU8tW3yE',
  'jK5hG2fD9aS7lP0oI4uY6tR3eW1qZ8xC5vB2nM7kJ4hG1fD0sA9pO6iU3yT8rE5w',
  '-----END RSA PRIVATE KEY-----',
].join('\n');

function redact(input: string, known: Array<{ name?: string; value: string }> = []) {
  const redactor = new Redactor(known);
  return { out: redactor.redact(input), counts: redactor.getCounts(), redactor };
}

describe('Redactor categories', () => {
  it('private_key: replaces the whole PEM block', () => {
    const { out, counts } = redact(`before\n${PEM}\nafter`);
    expect(out).toBe('before\n[REDACTED_PRIVATE_KEY_1]\nafter');
    expect(counts).toEqual({ private_key: 1 });
  });

  it('private_key: replaces an unterminated block up to the end of the text', () => {
    const { out } = redact('log: -----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASC');
    expect(out).toBe('log: [REDACTED_PRIVATE_KEY_1]');
  });

  it('jwt', () => {
    const { out, counts } = redact(`session ${JWT} ended`);
    expect(out).toBe('session [REDACTED_JWT_1] ended');
    expect(counts).toEqual({ jwt: 1 });
  });

  it('github_token: classic and fine-grained', () => {
    const { out, counts } = redact(`clone with ${GH_TOKEN} or ${GH_PAT}`);
    expect(out).not.toContain(GH_TOKEN);
    expect(out).not.toContain(GH_PAT);
    expect(counts).toEqual({ github_token: 2 });
  });

  it.each([
    ['AWS access key id', AWS_KEY],
    ['Google API key', GOOGLE_KEY],
    ['Slack token', SLACK],
    ['Stripe secret key', STRIPE],
  ])('cloud_key: %s', (_label, key) => {
    const { out, counts } = redact(`using ${key} here`);
    expect(out).not.toContain(key);
    expect(counts).toEqual({ cloud_key: 1 });
  });

  it('cloud_key and key_value_secret: an AWS secret next to its name', () => {
    const { out, counts } = redact(`aws_secret_access_key = ${AWS_SECRET}`);
    expect(out).not.toContain(AWS_SECRET);
    expect(counts.key_value_secret).toBe(1);
  });

  it('bearer_token: header and bare forms', () => {
    const header = redact('Authorization: Bearer abcdef1234567890ghijkl.mnop-qrst');
    expect(header.out).toBe('Authorization: Bearer [REDACTED_BEARER_TOKEN_1]');
    const bare = redact('retrying with Bearer 9f8e7d6c5b4a39281706f5e4d3c2b1a0');
    expect(bare.out).toBe('retrying with Bearer [REDACTED_BEARER_TOKEN_1]');
    const basic = redact('authorization: Basic dXNlcjpwYXNzd29yZA==');
    expect(basic.out).not.toContain('dXNlcjpwYXNzd29yZA==');
    expect(basic.counts).toEqual({ bearer_token: 1 });
  });

  it('bearer_token: leaves prose such as "Bearer authentication" alone', () => {
    const { out, counts } = redact('Bearer authentication is required');
    expect(out).toBe('Bearer authentication is required');
    expect(counts).toEqual({});
  });

  it.each([
    'postgres://app_user:s3cretPw@db.internal:5432/orders',
    'mongodb+srv://admin:hunter22@cluster0.mongodb.net/db',
    'redis://default:r3disPass@cache.internal:6379',
    'amqp://guest:guest@rabbit:5672/vhost',
  ])('connection_string: %s', (url) => {
    const { out, counts } = redact(`connect failed: ${url} timeout`);
    expect(out).not.toMatch(/s3cretPw|hunter22|r3disPass|guest:guest/);
    expect(out).toMatch(/^connect failed: [a-z+]+:\/\/\[REDACTED_CONNECTION_STRING_1\] timeout$/);
    expect(counts).toEqual({ connection_string: 1 });
  });

  it('connection_string: leaves URLs with no credentials alone', () => {
    const { out } = redact('GET http://localhost:3000/api/orders and redis://cache:6379/0');
    expect(out).toBe('GET http://localhost:3000/api/orders and redis://cache:6379/0');
  });

  it('password: JSON, env style, URL query and CLI flag', () => {
    const json = redact('{"user":"bob","password":"hunter2"}');
    expect(json.out).toBe('{"user":"bob","password":"[REDACTED_PASSWORD_1]"}');
    expect(json.counts).toEqual({ password: 1 });
    expect(redact('DB_PASSWORD=Sup3rS3cret!').out).toBe('DB_PASSWORD=[REDACTED_PASSWORD_1]');
    expect(redact('/login?user=bob&passwd=abc123&x=1').out).toBe('/login?user=bob&passwd=[REDACTED_PASSWORD_1]&x=1');
    expect(redact('mysql --user root --password=rootpw123').out).toBe('mysql --user root --password=[REDACTED_PASSWORD_1]');
    expect(redact("pwd: 'pa55'").out).toBe("pwd: '[REDACTED_PASSWORD_1]'");
  });

  it('key_value_secret: names that hold credentials', () => {
    const cases: Array<[string, string]> = [
      ['api_key=abc123def456', 'abc123def456'],
      ['apiKey: "zzTop-9981"', 'zzTop-9981'],
      ['client_secret=Zm9vYmFyYmF6', 'Zm9vYmFyYmF6'],
      ['access_token: tok_8a7b6c5d4e', 'tok_8a7b6c5d4e'],
      ['SECRET_KEY=django-insecure-abc123', 'django-insecure-abc123'],
      ['x-api-key: 7d3f9a2b1c', '7d3f9a2b1c'],
    ];
    for (const [input, secret] of cases) {
      const { out, counts } = redact(input);
      expect(out).not.toContain(secret);
      expect(counts.key_value_secret).toBe(1);
    }
  });

  it('key_value_secret: leaves code and token counters alone', () => {
    const samples = [
      'const password = getPassword();',
      'password: string;',
      'token = this.config.token',
      'apiKey: process.env.API_KEY',
      'max_tokens=800',
      'prompt_tokens: 1200',
      'primary_key: id',
      'password: undefined',
    ];
    for (const sample of samples) {
      const { out, counts } = redact(sample);
      expect(out).toBe(sample);
      expect(counts).toEqual({});
    }
  });

  it('email', () => {
    const { out, counts } = redact('user jane.doe+ops@example.co.uk failed; cc bob@corp.io');
    expect(out).toBe('user [REDACTED_EMAIL_1] failed; cc [REDACTED_EMAIL_2]');
    expect(counts).toEqual({ email: 2 });
  });

  it('email: leaves an SSH remote alone', () => {
    expect(redact('git clone git@github.com:acme/app.git').out).toBe('git clone git@github.com:acme/app.git');
  });

  it('ip_address: IPv4 and IPv6, but not loopback, versions or invalid octets', () => {
    const { out, counts } = redact('from 203.0.113.42 and 2001:db8::8a2e:370:7334, not 127.0.0.1, 999.1.1.1 or v1.2.3.4');
    expect(out).toBe('from [REDACTED_IP_ADDRESS_1] and [REDACTED_IP_ADDRESS_2], not 127.0.0.1, 999.1.1.1 or v1.2.3.4');
    expect(counts).toEqual({ ip_address: 2 });
  });

  it('high_entropy: a random token with no name or prefix', () => {
    const token = 'Xk9fQ2mR7vL4pZ8wN3tY6bH1cJ5sD0aG';
    const { out, counts } = redact(`reply body: ${token}`);
    expect(out).toBe('reply body: [REDACTED_HIGH_ENTROPY_1]');
    expect(counts).toEqual({ high_entropy: 1 });
  });

  it('high_entropy: leaves commit SHAs, UUIDs, hashes, long identifiers and paths alone', () => {
    const samples = [
      'commit 9fceb02d0ae598e95dc970b74767f19372d61af8',
      'request 3f2b8c1e-9d4a-4e7b-a1c6-5d8f0e2b7a34 failed',
      'sha256 e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      'at getUserAccountByIdentifierAndProject (src/users/user-account.service.ts:42:11)',
      'static/js/main.3f9a8c7b1d2e4f60a1b2c3d4.chunk.js',
      '/usr/local/lib/node_modules/some-package/lib/internal/long-module-name.js',
      'ThisIsAVeryLongCamelCaseIdentifierName',
    ];
    for (const sample of samples) {
      const { out, counts } = redact(sample);
      expect(out).toBe(sample);
      expect(counts).toEqual({});
    }
  });

  it('env_value: hides the exact value of a known variable, in plain and JSON-escaped form', () => {
    const value = 'abc/def+ghi=jkl:mno';
    const pem = 'line1\nline2-secret-body';
    const { out, counts } = redact(
      `value ${value}; escaped ${JSON.stringify(pem).slice(1, -1)}; raw ${pem}`,
      [
        { name: 'WEIRD_VALUE', value },
        { name: 'KEY_MATERIAL', value: pem },
      ],
    );
    expect(out).not.toContain(value);
    expect(out).not.toContain('line2-secret-body');
    expect(counts).toEqual({ env_value: 3 });
  });

  it('env_value: ignores short and trivial values, so ordinary words are not erased', () => {
    const { out, counts } = redact('NODE_ENV production, port 3000, debug true', [
      { value: 'production' },
      { value: '3000' },
      { value: 'true' },
      { value: 'ab' },
    ]);
    expect(out).toBe('NODE_ENV production, port 3000, debug true');
    expect(counts).toEqual({});
  });

  it('collectEnvSecrets: takes secret-looking variables only', () => {
    const secrets = collectEnvSecrets({
      JWT_ACCESS_SECRET: 'jwt-secret-value-123',
      DB_PASSWORD: 'postgres-password',
      DATABASE_URL: 'postgres://u:p@h/db',
      GITHUB_APP_PRIVATE_KEY: 'pem-body-goes-here',
      PORT: '3000',
      FRONTEND_URL: 'http://localhost:3000',
      SHORT_SECRET: 'abc',
      EMPTY_TOKEN: undefined,
    });
    expect(secrets.map((s) => s.name).sort()).toEqual([
      'DATABASE_URL',
      'DB_PASSWORD',
      'GITHUB_APP_PRIVATE_KEY',
      'JWT_ACCESS_SECRET',
    ]);
  });
});

describe('Redactor behaviour', () => {
  it('uses the same placeholder for the same value, and a new one for a different value', () => {
    const { out, counts } = redact('a@x.io then b@x.io then a@x.io again');
    expect(out).toBe('[REDACTED_EMAIL_1] then [REDACTED_EMAIL_2] then [REDACTED_EMAIL_1] again');
    expect(counts).toEqual({ email: 3 });
  });

  it('keeps placeholders stable across separate calls on one instance', () => {
    const redactor = new Redactor();
    expect(redactor.redact('a@x.io')).toBe('[REDACTED_EMAIL_1]');
    expect(redactor.redact('log: a@x.io')).toBe('log: [REDACTED_EMAIL_1]');
    expect(redactor.getCounts()).toEqual({ email: 2 });
  });

  it('placeholders carry nothing derived from the value', () => {
    const a = redact(`token=${GH_TOKEN}`).out;
    const b = redact(`token=${'ghp_' + 'Z9y8X7w6V5u4T3s2R1q0P9o8N7m6L5k4J3i2'}`).out;
    expect(a).toBe(b);
  });

  it('counts record categories and numbers only, never values', () => {
    const { counts } = redact(`${GH_TOKEN} ${JWT} a@x.io password=hunter2 ${AWS_KEY}`);
    const serialised = JSON.stringify(counts);
    expect(serialised).not.toMatch(/ghp_|eyJ|@x\.io|hunter2|AKIA/);
    expect(Object.values(counts).every((n) => typeof n === 'number')).toBe(true);
  });

  it('is idempotent: redacting redacted text changes nothing', () => {
    const once = redact(`${GH_TOKEN} a@x.io password=hunter2 postgres://u:p@h/db 203.0.113.9`).out;
    const twice = new Redactor().redact(once);
    expect(twice).toBe(once);
  });

  it('handles a mix in one text and reports each category', () => {
    const text = [
      `ERROR 2024-05-01 request from 198.51.100.7 by carol@acme.io`,
      `  Authorization: Bearer ${'x'.repeat(8)}ABCDEF0123456789zz`,
      `  DATABASE_URL=postgres://svc:dbpw12@db:5432/app`,
      `  token ${GH_TOKEN}`,
    ].join('\n');
    const { out, counts } = redact(text);
    expect(out).not.toMatch(/198\.51|carol@|ABCDEF0123456789|dbpw12|ghp_/);
    expect(Object.keys(counts).sort()).toEqual(['bearer_token', 'connection_string', 'email', 'github_token', 'ip_address']);
  });

  it('returns empty input unchanged', () => {
    expect(redact('').out).toBe('');
  });
});
