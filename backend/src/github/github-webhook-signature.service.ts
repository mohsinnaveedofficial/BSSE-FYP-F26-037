import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'crypto';

@Injectable()
export class GithubWebhookSignatureService {
  constructor(private readonly configService: ConfigService) {}

  isValid(
    rawBody: Buffer | undefined,
    signatureHeader: string | undefined,
  ): boolean {
    if (!rawBody?.length || !signatureHeader) {
      return false;
    }
    const prefix = 'sha256=';
    if (!signatureHeader.startsWith(prefix)) {
      return false;
    }
    const secret = this.configService.getOrThrow<string>(
      'GITHUB_WEBHOOK_SECRET',
    );
    const expected = createHmac('sha256', secret).update(rawBody).digest();
    const actualHex = signatureHeader.slice(prefix.length);
    let actual: Buffer;
    try {
      actual = Buffer.from(actualHex, 'hex');
    } catch {
      return false;
    }
    if (actual.length !== expected.length) {
      return false;
    }
    return timingSafeEqual(actual, expected);
  }
}
