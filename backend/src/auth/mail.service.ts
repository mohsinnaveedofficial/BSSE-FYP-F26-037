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
      const port = Number(this.configService.get<string>('SMTP_PORT') ?? 587);
      const rawSecure = this.configService.get<string | boolean>('SMTP_SECURE');
      const secure =
        rawSecure !== undefined && rawSecure !== ''
          ? String(rawSecure).toLowerCase() === 'true'
          : port === 465;

      this.transporter = nodemailer.createTransport({
        host,
        port,
        secure,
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

