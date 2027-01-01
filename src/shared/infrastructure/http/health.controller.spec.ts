import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Response } from 'express';
import type { DataSource } from 'typeorm';
import { HealthController } from './health.controller.js';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const res = () => ({ status: vi.fn() }) as unknown as Response;

describe('GET /health', () => {
  it('répond ok quand la base répond et que le service IA n’est pas configuré', async () => {
    vi.stubEnv('AI_SERVICE_URL', '');
    const controller = new HealthController({ query: vi.fn(async () => [{ '?column?': 1 }]) } as unknown as DataSource);
    const response = res();

    const body = await controller.health(response);

    expect(body.status).toBe('ok');
    expect(body.checks.database.status).toBe('up');
    expect(body.checks.aiService.status).toBe('disabled');
    expect(response.status).not.toHaveBeenCalled();
  });

  it('répond 503 quand la base ne répond plus', async () => {
    vi.stubEnv('AI_SERVICE_URL', '');
    const controller = new HealthController({ query: vi.fn().mockRejectedValue(new Error('down')) } as unknown as DataSource);
    const response = res();

    const body = await controller.health(response);

    expect(body.status).toBe('down');
    expect(response.status).toHaveBeenCalledWith(503);
  });

  it('signale un service IA injoignable comme dégradé, avec l’état de l’indexation sinon', async () => {
    vi.stubEnv('AI_SERVICE_URL', 'http://ai:8000');
    vi.stubEnv('AI_SERVICE_INTERNAL_TOKEN', 'test-internal-token-0123456789');
    const db = { query: vi.fn(async () => []) } as unknown as DataSource;

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNREFUSED')));
    expect((await new HealthController(db).health(res())).status).toBe('degraded');

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => ({
        ok: true,
        json: async () => (url.endsWith('/stats') ? { pending: 2, failed: 1 } : { status: 'ok' }),
      })),
    );
    const body = await new HealthController(db).health(res());
    expect(body.status).toBe('ok');
    expect(body.checks.aiService.details).toEqual({ indexing: { pending: 2, failed: 1 } });
  });
});
