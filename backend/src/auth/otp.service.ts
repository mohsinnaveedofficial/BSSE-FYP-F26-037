import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { MoreThan, Repository } from 'typeorm';
import { Otp, OtpType } from './entities/otp.entity';
import { MailService } from './mail.service';

@Injectable()
export class OtpService {
  constructor(
    @InjectRepository(Otp)
    private readonly otpRepository: Repository<Otp>,
    private readonly mailService: MailService,
  ) {}

  async generateAndSendOtp(email: string, type: OtpType): Promise<void> {
    const code = Math.floor(100000 + Math.random() * 900000).toString();
    const hashedOtp = await bcrypt.hash(code, 10);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await this.otpRepository.delete({ email: email.toLowerCase(), type });

    const otp = this.otpRepository.create({
      email: email.toLowerCase(),
      hashedOtp,
      type,
      expiresAt,
    });
    await this.otpRepository.save(otp);

    let subject = 'OpsIntel - Verification Code';
    let message = `Your verification code is: ${code}. It expires in 10 minutes.`;

    if (type === OtpType.LOGIN) {
      subject = 'OpsIntel - Login OTP';
      message = `Your login OTP is: ${code}. It expires in 10 minutes.`;
    } else if (type === OtpType.PASSWORD_RESET) {
      subject = 'OpsIntel - Password Reset OTP';
      message = `Your password reset code is: ${code}. It expires in 10 minutes.`;
    }

    await this.mailService.sendMail(email, subject, message);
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

