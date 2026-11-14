import { ConfigService } from '@nestjs/config';
import { TokenEncryptionService } from './token-encryption.service';

describe('TokenEncryptionService', () => {
  const hexKey = 'a'.repeat(64);
  let service: TokenEncryptionService;

  beforeEach(() => {
    service = new TokenEncryptionService({
      getOrThrow: jest.fn().mockReturnValue(hexKey),
    } as unknown as ConfigService);
  });

  it('round-trips a GitHub token', () => {
    const token = 'gho_test_token_value';
    const encrypted = service.encrypt(token);
    expect(encrypted).not.toContain(token);
    expect(service.decrypt(encrypted)).toBe(token);
  });

  it('produces different ciphertext each call', () => {
    const token = 'gho_test_token_value';
    expect(service.encrypt(token)).not.toBe(service.encrypt(token));
  });
});
