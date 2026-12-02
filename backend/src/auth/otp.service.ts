import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { randomInt } from 'crypto';
import { MoreThan, Repository } from 'typeorm';
import { otpEmail } from './email-templates';
import { Otp, OtpType } from './entities/otp.entity';
import { MailService } from './mail.service';

const OTP_TTL_MINUTES = 10;

@Injectable()
export class OtpService {
  constructor(
    @InjectRepository(Otp)
    private readonly otpRepository: Repository<Otp>,
    private readonly mailService: MailService,
  ) { }

  async generateAndSendOtp(email: string, type: OtpType): Promise<void> {
    const code = randomInt(100000, 1000000).toString();
    const hashedOtp = await bcrypt.hash(code, 10);
    const expiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60 * 1000);

    await this.otpRepository.delete({ email: email.toLowerCase(), type });

    const otp = this.otpRepository.create({
      email: email.toLowerCase(),
      hashedOtp,
      type,
      expiresAt,
    });
    await this.otpRepository.save(otp);

    const purpose =
      type === OtpType.LOGIN
        ? 'login'
        : type === OtpType.PASSWORD_RESET
          ? 'password-reset'
          : 'verify-email';
    const mail = otpEmail(purpose, code, OTP_TTL_MINUTES);

    await this.mailService.sendMail(email, mail.subject, mail.text, {
      html: mail.html,
    });
  }

  async verifyOtp(
    email: string,
    code: string,
    type: OtpType,
  ): Promise<boolean> {
    const otps = await this.otpRepository.find({
      where: {
        email: email.toLowerCase(),
        type,
        expiresAt: MoreThan(new Date()),
      },
    });

    for (const record of otps) {
      const match = await bcrypt.compare(code, record.hashedOtp);
      if (match) {
        await this.otpRepository.delete({ email: email.toLowerCase(), type });
        return true;
      }
    }

    return false;
  }
}

