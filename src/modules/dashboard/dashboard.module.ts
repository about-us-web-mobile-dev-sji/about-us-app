import { Module } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { MediathequeModule } from '../mediatheque/mediatheque.module.js';
import {
  AI_SERVICE_CONFIG,
  type AiServiceConfig,
} from '../mediatheque/infrastructure/ai-service.config.js';
import {
  DASHBOARD_STATS_READER,
  INDEXING_STATS_GATEWAY,
  type DashboardStatsReader,
  type IndexingStatsGateway,
} from './application/ports/dashboard-stats.reader.js';
import { GetDashboard } from './application/use-cases/queries/get-dashboard/get-dashboard.js';
import { HttpIndexingStatsGateway } from './infrastructure/ai/http-indexing-stats.gateway.js';
import { DashboardController } from './infrastructure/http/dashboard.controller.js';
import { SqlDashboardStatsReader } from './infrastructure/persistence/sql-dashboard-stats.reader.js';

@Module({
  imports: [MediathequeModule],
  controllers: [DashboardController],
  providers: [
    {
      provide: DASHBOARD_STATS_READER,
      inject: [DataSource],
      useFactory: (dataSource: DataSource) => new SqlDashboardStatsReader(dataSource),
    },
    {
      provide: INDEXING_STATS_GATEWAY,
      inject: [AI_SERVICE_CONFIG],
      useFactory: (config: AiServiceConfig) => new HttpIndexingStatsGateway(config),
    },
    {
      provide: GetDashboard,
      inject: [DASHBOARD_STATS_READER, INDEXING_STATS_GATEWAY],
      useFactory: (stats: DashboardStatsReader, indexing: IndexingStatsGateway) =>
        new GetDashboard(stats, indexing),
    },
  ],
})
export class DashboardModule {}
