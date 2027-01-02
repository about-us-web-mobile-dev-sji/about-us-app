import { Logger } from '@nestjs/common';
import type { AiServiceConfig } from '../../../mediatheque/infrastructure/ai-service.config.js';
import type {
  IndexingCounts,
  IndexingStatsGateway,
} from '../../application/ports/dashboard-stats.reader.js';

export class HttpIndexingStatsGateway implements IndexingStatsGateway {
  private readonly logger = new Logger(HttpIndexingStatsGateway.name);

  constructor(private readonly config: AiServiceConfig) {}

  async counts(): Promise<IndexingCounts | null> {
    if (!this.config.enabled) return null;
    try {
      const response = await fetch(`${this.config.baseUrl}/internal/resources/stats`, {
        headers: { Authorization: `Bearer ${this.config.internalToken}` },
        signal: AbortSignal.timeout(this.config.timeoutMs),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return (await response.json()) as IndexingCounts;
    } catch (error) {
      this.logger.warn(
        `Could not read indexing stats: ${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    }
  }
}
