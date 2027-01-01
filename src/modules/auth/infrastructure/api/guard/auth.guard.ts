import {
  Inject,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AuthenticateUseCase } from '../../../application/use-cases/queries/authenticate/Authenticate.js';
import type { AuthenticateOutput } from '../../../application/use-cases/queries/authenticate/AuthenticateOutput.js';
import { accessToken } from '../auth-transport.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';

export type AuthenticatedRequest = Request & { auth: AuthenticateOutput };

/**
 * Registered globally (APP_GUARD): every route requires a valid access token
 * unless it is marked @Public(). Controllers may still list it in @UseGuards:
 * a request already authenticated is not authenticated twice.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(AuthenticateUseCase)
    private readonly authenticate: AuthenticateUseCase,
    @Inject(Reflector)
    private readonly reflector: Reflector,
  ) {}
  async canActivate(context: ExecutionContext) {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (req.auth) return true;
    req.auth = await this.authenticate.handle({
      accessToken: accessToken(req),
    });
    return true;
  }
}
