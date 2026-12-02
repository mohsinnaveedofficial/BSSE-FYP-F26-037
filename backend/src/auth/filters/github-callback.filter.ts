import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthService } from '../auth.service';

/**
 * The GitHub callback is a browser navigation, so failures must send the user
 * back to the app with a readable message instead of rendering raw JSON.
 */
@Catch()
export class GithubCallbackFilter implements ExceptionFilter {
  private readonly logger = new Logger(GithubCallbackFilter.name);

  constructor(private readonly authService: AuthService) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request>();
    const res = ctx.getResponse<Response>();

    const denied = req.query?.error === 'access_denied';
    const message = denied
      ? 'GitHub authorization was cancelled.'
      : exception instanceof HttpException
        ? this.messageOf(exception)
        : 'Could not complete GitHub sign-in. Please try again.';
    if (!(exception instanceof HttpException)) {
      this.logger.error(`GitHub callback failed: ${String(exception)}`);
    }

    const state =
      typeof req.query?.state === 'string' ? req.query.state : undefined;
    const link = this.authService.verifyGithubLinkState(state);
    const target = link
      ? this.withParam(link.returnTo, 'github_error', message)
      : this.withParam('/auth/login', 'error', message);

    res.redirect(this.authService.frontendUrl(target));
  }

  private messageOf(exception: HttpException): string {
    const body = exception.getResponse();
    if (typeof body === 'string') {
      return body;
    }
    const raw = (body as { message?: string | string[] }).message;
    return Array.isArray(raw) ? raw[0] : (raw ?? exception.message);
  }

  private withParam(path: string, key: string, value: string): string {
    const separator = path.includes('?') ? '&' : '?';
    return `${path}${separator}${key}=${encodeURIComponent(value)}`;
  }
}
