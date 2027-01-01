import type { ExecutionContext } from '@nestjs/common';
import { UnauthorizedException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InternalServiceGuard } from './infrastructure/http/internal-service.guard.js';

afterEach(() => vi.unstubAllEnvs());

const context = (authorization?: string) =>
  ({
    switchToHttp: () => ({ getRequest: () => ({ get: () => authorization }) }),
  }) as unknown as ExecutionContext;

describe('InternalServiceGuard', () => {
  it('accepte le jeton interne du service IA et refuse le reste', () => {
    vi.stubEnv('AI_SERVICE_URL', 'http://ai:8000');
    vi.stubEnv('AI_SERVICE_INTERNAL_TOKEN', 'test-internal-token-0123456789');
    const guard = new InternalServiceGuard();

    expect(guard.canActivate(context('Bearer test-internal-token-0123456789'))).toBe(true);
    expect(() => guard.canActivate(context('Bearer un-jeton-utilisateur'))).toThrow(UnauthorizedException);
    expect(() => guard.canActivate(context())).toThrow(UnauthorizedException);
  });

  it('refuse tout quand aucun jeton interne n’est configuré', () => {
    vi.stubEnv('AI_SERVICE_INTERNAL_TOKEN', '');
    expect(() => new InternalServiceGuard().canActivate(context('Bearer '))).toThrow(UnauthorizedException);
  });
});
