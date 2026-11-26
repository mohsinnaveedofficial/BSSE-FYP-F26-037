import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private transporter: nodemailer.Transporter | null = null;

  constructor(private readonly configService: ConfigService) {
    const host = this.configService.get<string>('SMTP_HOST');
    if (host) {
      this.transporter = nodemailer.createTransport({
        host,
        port: this.configService.get<number>('SMTP_PORT') ?? 587,
        secure: this.configService.get<boolean>('SMTP_SECURE') ?? false,
        auth: {
          user: this.configService.get<string>('SMTP_USER'),
          pass: this.configService.get<string>('SMTP_PASS'),
        },
      });
    }
  }

  async sendMail(
    to: string,
    subject: string,
    text: string,
    options?: { html?: string; throwOnError?: boolean },
  ): Promise<void> {
    const from =
      this.configService.get<string>('SMTP_FROM') ?? 'noreply@opsintel.local';

    if (this.transporter) {
      try {
        await this.transporter.sendMail({
          from,
          to,
          subject,
          text,
          ...(options?.html ? { html: options.html } : {}),
        });
        return;
      } catch (error) {
        this.logger.error(`Failed to send email to ${to}: ${error}`);
        if (options?.throwOnError) {
          throw error;
        }
      }
    }

    this.logger.log(
      `[EMAIL DISPATCH] To: ${to} | Subject: ${subject} | Content: ${text}`,
    );
  }
}

