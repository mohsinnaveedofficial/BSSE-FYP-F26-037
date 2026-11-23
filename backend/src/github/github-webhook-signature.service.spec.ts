import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { createHmac } from 'crypto';
import { GithubWebhookSignatureService } from './github-webhook-signature.service';

const SECRET = 'test-webhook-secret';

function sign(body: Buffer): string {
  return 'sha256=' + createHmac('sha256', SECRET).update(body).digest('hex');
}

describe('GithubWebhookSignatureService', () => {
  let service: GithubWebhookSignatureService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GithubWebhookSignatureService,
        {
          provide: ConfigService,
          useValue: {
            getOrThrow: jest.fn().mockReturnValue(SECRET),
          },
        },
      ],
    }).compile();

    service = module.get(GithubWebhookSignatureService);
  });

  it('returns true for a correct HMAC SHA-256 signature', () => {
    const body = Buffer.from('{"action":"push"}');
    expect(service.isValid(body, sign(body))).toBe(true);
  });

  it('returns false when the signature does not match', () => {
    const body = Buffer.from('{"action":"push"}');
    expect(service.isValid(body, 'sha256=deadbeef')).toBe(false);
  });

  it('returns false when the signature header is missing', () => {
    const body = Buffer.from('{"action":"push"}');
    expect(service.isValid(body, undefined)).toBe(false);
  });

  it('returns false when rawBody is undefined', () => {
    expect(service.isValid(undefined, 'sha256=anything')).toBe(false);
  });

  it('returns false when rawBody is an empty buffer', () => {
    expect(service.isValid(Buffer.alloc(0), sign(Buffer.alloc(0)))).toBe(false);
  });

  it('returns false when the prefix is missing (bare hex)', () => {
    const body = Buffer.from('hello');
    const bare = createHmac('sha256', SECRET).update(body).digest('hex');
    expect(service.isValid(body, bare)).toBe(false);
  });

  it('returns false when the signature uses the wrong prefix', () => {
    const body = Buffer.from('hello');
    const hex = createHmac('sha256', SECRET).update(body).digest('hex');
    expect(service.isValid(body, `sha1=${hex}`)).toBe(false);
  });

  it('returns false for a tampered body even with a valid signature for the original', () => {
    const original = Buffer.from('{"action":"push"}');
    const tampered = Buffer.from('{"action":"HACKED"}');
    expect(service.isValid(tampered, sign(original))).toBe(false);
  });

  it('returns false when signature hex is invalid (non-hex chars)', () => {
    const body = Buffer.from('test');
    expect(service.isValid(body, 'sha256=zzzzzzzz')).toBe(false);
  });
});

