import {
  Injectable,
  SetMetadata,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { DomainException } from '../../domain/exceptions/domain.exception.js';

export interface RateLimitOptions {
  /** Requests allowed per window and per caller. */
  limit: number;
  windowMs: number;
}

const RATE_LIMIT = 'rate-limit';

/**
 * Caps how often one caller may hit a route: the signed-in user when there is
 * one, otherwise the client IP. Counters live in memory (single instance).
 */
export const RateLimit = (options: RateLimitOptions) => SetMetadata(RATE_LIMIT, options);

export class RateLimitExceededException extends DomainException {
  constructor(retryAfterSeconds: number) {
    super('Too many requests', 'RATE_LIMITED', 429, { retryAfterSeconds });
  }
}

interface Window {
  count: number;
  resetAt: number;
}

@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly windows = new Map<string, Window>();
  private lastSweep = 0;

  constructor(
    private readonly reflector: Reflector,
    private readonly now: () => number = Date.now,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const options = this.reflector.getAllAndOverride<RateLimitOptions | undefined>(RATE_LIMIT, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!options) return true;

    const http = context.switchToHttp();
    const request = http.getRequest<Request & { auth?: { subjectId?: string } }>();
    const caller = request.auth?.subjectId ?? `ip:${request.ip ?? 'unknown'}`;
    const key = `${context.getClass().name}.${context.getHandler().name}:${caller}`;
    const now = this.now();
    this.sweep(now);

    const current = this.windows.get(key);
    const window = current && current.resetAt > now ? current : { count: 0, resetAt: now + options.windowMs };
    window.count += 1;
    this.windows.set(key, window);

    if (window.count > options.limit) {
      const retryAfter = Math.ceil((window.resetAt - now) / 1000);
      http.getResponse<Response>().setHeader?.('Retry-After', String(retryAfter));
      throw new RateLimitExceededException(retryAfter);
    }
    return true;
  }

  /** Drops expired windows at most once a minute so the map stays small. */
  private sweep(now: number): void {
    if (now - this.lastSweep < 60_000) return;
    this.lastSweep = now;
    for (const [key, window] of this.windows) {
      if (window.resetAt <= now) this.windows.delete(key);
    }
  }
}
