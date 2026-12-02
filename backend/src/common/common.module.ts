import { Global, Module } from '@nestjs/common';
import { MailService } from '../auth/mail.service';
import { TokenEncryptionService } from './crypto/token-encryption.service';

@Global()
@Module({
  providers: [TokenEncryptionService, MailService],
  exports: [TokenEncryptionService, MailService],
})
export class CommonModule { }
