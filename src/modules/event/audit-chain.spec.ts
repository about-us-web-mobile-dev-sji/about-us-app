import { randomUUID } from 'node:crypto';
import { firstValueFrom, of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { DomainException } from '../../shared/domain/exceptions/domain.exception.js';
import { EventLogService } from './application/services/event-log.service.js';
import { EventLog } from './domain/entities/event-log.js';
import { AuditChain } from './domain/services/audit-chain.js';
import { AuditInterceptor } from './infrastructure/http/audit.interceptor.js';
import { InMemoryEventLogRepository } from './infrastructure/persistence/in-memory-event-log.repository.js';

const entry = (name: string) => ({
  name,
  message: `Message ${name}`,
  entityType: 'test',
  entityId: randomUUID(),
  actorId: 'u-1',
  payload: { value: name },
});

describe('Chaîne d’audit (non-répudiation)', () => {
  it('chaîne chaque entrée à la précédente', async () => {
    const repo = new InMemoryEventLogRepository();
    const service = new EventLogService(repo);

    const first = await service.record(entry('a'));
    const second = await service.record(entry('b'));

    expect(first.sequence).toBe(1);
    expect(first.previousHash).toBeNull();
    expect(second.sequence).toBe(2);
    expect(second.previousHash).toBe(first.hash);
    expect(second.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await service.verifyChain()).toEqual({ valid: true, checked: 2, brokenAt: null });
  });

  it('détecte une entrée modifiée après coup', async () => {
    const repo = new InMemoryEventLogRepository();
    const service = new EventLogService(repo);
    await service.record(entry('a'));
    const target = await service.record(entry('b'));
    await service.record(entry('c'));

    const tampered = EventLog.reconstitute({ ...target.toPrimitives(), payload: { value: 'falsifié' } });
    repo.replace(tampered);

    expect(await service.verifyChain()).toEqual({
      valid: false,
      checked: 1,
      brokenAt: { id: target.id, sequence: 2 },
    });
  });

  it('détecte une entrée supprimée', async () => {
    const entries: EventLog[] = [];
    let previous: { sequence: number; hash: string } | null = null;
    for (const name of ['a', 'b', 'c']) {
      const sealed = AuditChain.seal(EventLog.create(entry(name)), previous);
      entries.push(sealed);
      previous = { sequence: sealed.sequence!, hash: sealed.hash! };
    }

    expect(AuditChain.firstBreak([entries[0], entries[2]], null)).toBe(entries[2]);
    expect(AuditChain.firstBreak(entries, null)).toBeNull();
  });
});

describe('AuditInterceptor', () => {
  function context(request: Record<string, unknown>, statusCode = 200): ExecutionContext {
    return {
      getType: () => 'http',
      switchToHttp: () => ({ getRequest: () => request, getResponse: () => ({ statusCode }) }),
    } as unknown as ExecutionContext;
  }
  const request = (overrides: Record<string, unknown>) => ({
    method: 'POST',
    path: '/spaces',
    route: { path: '/spaces/:id/archive' },
    params: {},
    body: { password: 'secret', contentBase64: 'AAAA' },
    ip: '10.0.0.1',
    get: (header: string) => (header === 'user-agent' ? 'vitest' : undefined),
    ...overrides,
  });

  it('journalise une action réussie avec son auteur et sa cible, sans le corps', async () => {
    const record = vi.fn().mockResolvedValue(undefined);
    const interceptor = new AuditInterceptor({ record } as unknown as EventLogService);
    const spaceId = randomUUID();
    const handler: CallHandler = { handle: () => of({ ok: true }) };

    const result = await firstValueFrom(
      interceptor.intercept(context(request({ params: { id: spaceId }, auth: { user: { id: 'u-7' } } })), handler),
    );

    expect(result).toEqual({ ok: true });
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'http.action',
        message: 'POST /spaces/:id/archive',
        entityId: spaceId,
        actorId: 'u-7',
        payload: expect.objectContaining({ status: 200, outcome: 'success', ip: '10.0.0.1' }),
      }),
    );
    expect(JSON.stringify(record.mock.calls[0][0])).not.toContain('secret');
  });

  it('journalise une tentative de connexion échouée avec l’e-mail, puis relaie l’erreur', async () => {
    const record = vi.fn().mockResolvedValue(undefined);
    const interceptor = new AuditInterceptor({ record } as unknown as EventLogService);
    const failure = new DomainException('Invalid credentials', 'INVALID_CREDENTIALS', 401);
    const handler: CallHandler = { handle: () => throwError(() => failure) };

    await expect(
      firstValueFrom(
        interceptor.intercept(
          context(request({ path: '/auth/web/login/email', route: { path: '/auth/web/login/email' }, body: { email: ' A@X.CM ', password: 'x' } })),
          handler,
        ),
      ),
    ).rejects.toBe(failure);
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'http.action.failed',
        payload: expect.objectContaining({ status: 401, outcome: 'failure', email: 'a@x.cm' }),
      }),
    );
  });

  it('ignore les lectures et ne bloque pas l’action si le journal échoue', async () => {
    const record = vi.fn().mockRejectedValue(new Error('db down'));
    const interceptor = new AuditInterceptor({ record } as unknown as EventLogService);
    const handler: CallHandler = { handle: () => of('ok') };

    expect(await firstValueFrom(interceptor.intercept(context(request({ method: 'GET' })), handler))).toBe('ok');
    expect(
      await firstValueFrom(interceptor.intercept(context(request({ path: '/auth/web/refresh' })), handler)),
    ).toBe('ok');
    expect(record).not.toHaveBeenCalled();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await firstValueFrom(interceptor.intercept(context(request({})), handler))).toBe('ok');
  });
});
