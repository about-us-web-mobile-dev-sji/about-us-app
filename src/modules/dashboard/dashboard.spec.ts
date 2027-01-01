import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DataSource } from 'typeorm';
import { ROLES_KEY } from '../auth/infrastructure/api/decorators/roles.decorator.js';
import { aiServiceConfig } from '../mediatheque/infrastructure/ai-service.config.js';
import { GlobalRole } from '../user/domain/enum/global-role.enum.js';
import type { PlatformCounts } from './application/ports/dashboard-stats.reader.js';
import { GetDashboard } from './application/use-cases/queries/get-dashboard/get-dashboard.js';
import { HttpIndexingStatsGateway } from './infrastructure/ai/http-indexing-stats.gateway.js';
import { DashboardController } from './infrastructure/http/dashboard.controller.js';
import { SqlDashboardStatsReader } from './infrastructure/persistence/sql-dashboard-stats.reader.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const counts = (overrides: Partial<PlatformCounts> = {}): PlatformCounts => ({
  schools: { total: 3, active: 2, blocked: 0, inactive: 1 },
  users: { total: 10, active: 9, suspended: 1 },
  spaces: { total: 12, archived: 1 },
  documents: { total: 40, byCategorie: { pdf: 30, photo: 10 } },
  conversations: { total: 8, questionsLast7Days: 15 },
  reportedAnswers: { total: 2, last7Days: 0 },
  ...overrides,
});

describe('GetDashboard', () => {
  it('réunit les compteurs et l’indexation sans alerte quand tout va bien', async () => {
    const indexing = { pending: 1, processing: 0, indexed: 38, failed: 0, deleted: 2 };
    const output = await new GetDashboard(
      { counts: async () => counts() },
      { counts: async () => indexing },
    ).handle();

    expect(output.documents.total).toBe(40);
    expect(output.indexing).toEqual(indexing);
    expect(output.alerts).toEqual([]);
  });

  it('lève les alertes : réponses signalées, échecs d’indexation, écoles bloquées', async () => {
    const output = await new GetDashboard(
      {
        counts: async () =>
          counts({
            reportedAnswers: { total: 5, last7Days: 3 },
            schools: { total: 3, active: 1, blocked: 2, inactive: 0 },
          }),
      },
      { counts: async () => ({ pending: 0, processing: 0, indexed: 1, failed: 4, deleted: 0 }) },
    ).handle();

    expect(output.alerts).toEqual([
      { code: 'REPORTED_ANSWERS', count: 3 },
      { code: 'FAILED_INDEXING', count: 4 },
      { code: 'BLOCKED_SCHOOLS', count: 2 },
    ]);
  });

  it('signale un service IA injoignable', async () => {
    const output = await new GetDashboard({ counts: async () => counts() }, { counts: async () => null }).handle();

    expect(output.indexing).toBeNull();
    expect(output.alerts).toEqual([{ code: 'AI_SERVICE_UNREACHABLE', count: 1 }]);
  });
});

describe('SqlDashboardStatsReader', () => {
  it('convertit les comptes PostgreSQL (chaînes) en nombres', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('school.schools')) return [{ total: '3', active: '2', blocked: '0', inactive: '1' }];
      if (sql.includes('"user".users')) return [{ total: '10', active: '9', suspended: '1' }];
      if (sql.includes('spaces.spaces')) return [{ total: '12', archived: '1' }];
      if (sql.includes('GROUP BY categorie')) return [{ categorie: 'pdf', total: '30' }, { categorie: 'photo', total: '10' }];
      if (sql.includes('mediatheque.medias')) return [{ total: '40' }];
      if (sql.includes('reported_at IS NOT NULL')) return [{ total: '2', recent: '0' }];
      return [{ total: '8', recent: '15' }];
    });

    const result = await new SqlDashboardStatsReader({ query } as unknown as DataSource).counts();

    expect(result).toEqual(counts());
  });
});

describe('HttpIndexingStatsGateway', () => {
  const enabled = () =>
    new HttpIndexingStatsGateway(
      aiServiceConfig({
        AI_SERVICE_URL: 'http://localhost:8000',
        AI_SERVICE_INTERNAL_TOKEN: 'test-internal-token-0123456789',
      }),
    );

  it('lit /internal/resources/stats avec le jeton interne', async () => {
    const stats = { pending: 0, processing: 1, indexed: 2, failed: 0, deleted: 0 };
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => stats });
    vi.stubGlobal('fetch', fetchMock);

    expect(await enabled().counts()).toEqual(stats);
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:8000/internal/resources/stats');
  });

  it('renvoie null si le service IA est absent ou en erreur', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500 }));
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});

    expect(await enabled().counts()).toBeNull();
    expect(await new HttpIndexingStatsGateway(aiServiceConfig({})).counts()).toBeNull();
  });
});

describe('DashboardController', () => {
  it('est réservé au SUPER_ADMIN', () => {
    expect(Reflect.getMetadata(ROLES_KEY, DashboardController)).toEqual([GlobalRole.SUPER_ADMIN]);
  });
});
