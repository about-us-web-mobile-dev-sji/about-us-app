import { Injectable, UnauthorizedException, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { aiServiceConfig } from '../ai-service.config.js';

/**
 * Service-to-service routes (called by the AI service, never by a browser):
 * the caller must present the shared internal token (AI_SERVICE_INTERNAL_TOKEN)
 * as a Bearer token. A user session does not grant access.
 */
@Injectable()
export class InternalServiceGuard implements CanActivate {
  private readonly token = aiServiceConfig().internalToken;

  canActivate(context: ExecutionContext): boolean {
    const header = context.switchToHttp().getRequest<Request>().get('authorization') ?? '';
    const presented = /^Bearer (.+)$/i.exec(header)?.[1] ?? '';
    if (!this.token || !sameSecret(presented, this.token)) {
      throw new UnauthorizedException('Internal service token required');
    }
    return true;
  }
}

function sameSecret(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
