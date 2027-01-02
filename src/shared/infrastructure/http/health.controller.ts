import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import type { Response } from 'express';
import { DataSource } from 'typeorm';
import { Public } from '../../../modules/auth/infrastructure/api/decorators/public.decorator.js';
import { aiServiceConfig } from '../../../modules/mediatheque/infrastructure/ai-service.config.js';

type CheckStatus = 'up' | 'down' | 'disabled';

interface Check {
  status: CheckStatus;
  latencyMs?: number;
  details?: Record<string, unknown>;
}

/**
 * Supervision (cahier des charges §6) : état de l'API, de sa base et du service IA
 * (indexation comprise). 200 si la base répond (status « ok » ou « degraded » quand
 * le service IA manque), 503 sinon. Public : utilisé par la plateforme d'hébergement
 * et par les sondes de supervision ; n'expose aucune donnée métier.
 */
@Controller('health')
export class HealthController {
  private readonly ai = aiServiceConfig();

  constructor(private readonly dataSource: DataSource) {}

  @Public()
  @Get()
  async health(@Res({ passthrough: true }) res: Response) {
    const [database, aiService] = await Promise.all([this.database(), this.aiService()]);
    const status = database.status !== 'up' ? 'down' : aiService.status === 'down' ? 'degraded' : 'ok';
    if (status === 'down') res.status(HttpStatus.SERVICE_UNAVAILABLE);
    return { status, checkedAt: new Date().toISOString(), checks: { database, aiService } };
  }

  private async database(): Promise<Check> {
    const started = Date.now();
    try {
      await this.dataSource.query('SELECT 1');
      return { status: 'up', latencyMs: Date.now() - started };
    } catch {
      return { status: 'down', latencyMs: Date.now() - started };
    }
  }

  private async aiService(): Promise<Check> {
    if (!this.ai.enabled) return { status: 'disabled' };
    const started = Date.now();
    try {
      const health = await fetch(`${this.ai.baseUrl}/health`, { signal: AbortSignal.timeout(3000) });
      if (!health.ok) throw new Error(`HTTP ${health.status}`);
      // État de l'indexation : les échecs et la file d'attente signalent un worker en difficulté.
      const stats = await fetch(`${this.ai.baseUrl}/internal/resources/stats`, {
        headers: { Authorization: `Bearer ${this.ai.internalToken}` },
        signal: AbortSignal.timeout(3000),
      })
        .then((r) => (r.ok ? (r.json() as Promise<Record<string, number>>) : null))
        .catch(() => null);
      return {
        status: 'up',
        latencyMs: Date.now() - started,
        ...(stats ? { details: { indexing: stats } } : {}),
      };
    } catch {
      return { status: 'down', latencyMs: Date.now() - started };
    }
  }
}
