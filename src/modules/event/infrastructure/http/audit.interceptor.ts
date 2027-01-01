import {
  Injectable,
  Logger,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { HttpException } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { UUID } from 'node:crypto';
import { catchError, from, mergeMap, type Observable, throwError } from 'rxjs';
import { DomainException } from '../../../../shared/domain/exceptions/domain.exception.js';
import { EventLogService } from '../../application/services/event-log.service.js';

const MUTATIONS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
/** The Google web sign-in ends on a GET. */
const SIGN_IN_GETS = new Set(['/auth/web/google/callback']);
/** Silent token renewal happens on every page load: not an action, and it would flood the journal. */
const NOT_AUDITED = new Set(['/auth/web/refresh', '/auth/mobile/refresh']);
const NIL_UUID = '00000000-0000-0000-0000-000000000000' as UUID;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type AuditedRequest = Request & { auth?: { user?: { id?: string } } };

/**
 * Journal of every action that changes something (cahier des charges §4.5,
 * non-répudiation; §4.6, traçabilité des connexions): who, what, on which
 * resource, from where, with which result. Sign-in attempts are also recorded
 * when they fail. The request body is never stored (passwords, files).
 */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  private readonly logger = new Logger(AuditInterceptor.name);

  constructor(private readonly eventLogs: EventLogService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const req = context.switchToHttp().getRequest<AuditedRequest>();
    const res = context.switchToHttp().getResponse<Response>();
    if (NOT_AUDITED.has(req.path)) return next.handle();
    if (!MUTATIONS.has(req.method) && !SIGN_IN_GETS.has(req.path)) return next.handle();

    const isSignIn = req.path.startsWith('/auth/');
    return next.handle().pipe(
      mergeMap((value) => from(this.record(req, res.statusCode, 'success').then(() => value))),
      catchError((error: unknown) => {
        if (!isSignIn) return throwError(() => error);
        return from(this.record(req, statusOf(error), 'failure')).pipe(
          mergeMap(() => throwError(() => error)),
        );
      }),
    );
  }

  private async record(req: AuditedRequest, status: number, outcome: 'success' | 'failure') {
    const route = (req.route as { path?: string } | undefined)?.path ?? req.path;
    const params = req.params ?? {};
    const targetId = Object.values(params).find((value) => UUID_PATTERN.test(String(value)));
    const actorId = req.auth?.user?.id;
    const email =
      req.path.startsWith('/auth/') && typeof (req.body as { email?: unknown })?.email === 'string'
        ? (req.body as { email: string }).email.trim().toLowerCase()
        : undefined;
    try {
      await this.eventLogs.record({
        name: outcome === 'success' ? 'http.action' : 'http.action.failed',
        message: `${req.method} ${route}`,
        entityType: 'http_request',
        entityId: (targetId ?? actorId ?? NIL_UUID) as UUID,
        actorId,
        payload: {
          method: req.method,
          route,
          params,
          status,
          outcome,
          ip: req.ip ?? null,
          userAgent: req.get('user-agent') ?? null,
          ...(email ? { email } : {}),
        },
      });
    } catch (error) {
      // The action itself succeeded or failed on its own: auditing must not change that.
      this.logger.error(`Audit entry not written: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

function statusOf(error: unknown): number {
  if (error instanceof DomainException) return error.statusCode;
  if (error instanceof HttpException) return error.getStatus();
  return 500;
}
