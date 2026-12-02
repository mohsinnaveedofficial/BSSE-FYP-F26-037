import { ExecutionContext, Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Request } from 'express';

@Injectable()
export class GithubAuthGuard extends AuthGuard('github') {
    /**
     * Forwards a signed `state` (used by the "Connect GitHub" flow) to the
     * GitHub authorize URL so it comes back on the callback.
     */
    getAuthenticateOptions(context: ExecutionContext) {
        const req = context.switchToHttp().getRequest<Request>();
        const state = req.query?.state;
        return typeof state === 'string' && state ? { state } : {};
    }
}
