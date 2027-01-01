import type {
  DashboardStatsReader,
  IndexingCounts,
  IndexingStatsGateway,
  PlatformCounts,
} from '../../../ports/dashboard-stats.reader.js';

export interface DashboardAlert {
  code: 'REPORTED_ANSWERS' | 'FAILED_INDEXING' | 'BLOCKED_SCHOOLS' | 'AI_SERVICE_UNREACHABLE';
  count: number;
}

export interface DashboardOutput extends PlatformCounts {
  indexing: IndexingCounts | null;
  alerts: DashboardAlert[];
  generatedAt: Date;
}

/**
 * Platform dashboard (cahier des charges §4.5): schools, users, corpus,
 * processing and alerts in one call.
 */
export class GetDashboard {
  constructor(
    private readonly stats: DashboardStatsReader,
    private readonly indexing: IndexingStatsGateway,
  ) {}

  async handle(): Promise<DashboardOutput> {
    const [counts, indexing] = await Promise.all([this.stats.counts(), this.indexing.counts()]);

    const alerts: DashboardAlert[] = [];
    if (counts.reportedAnswers.last7Days > 0) {
      alerts.push({ code: 'REPORTED_ANSWERS', count: counts.reportedAnswers.last7Days });
    }
    if (indexing === null) {
      alerts.push({ code: 'AI_SERVICE_UNREACHABLE', count: 1 });
    } else if (indexing.failed > 0) {
      alerts.push({ code: 'FAILED_INDEXING', count: indexing.failed });
    }
    if (counts.schools.blocked > 0) {
      alerts.push({ code: 'BLOCKED_SCHOOLS', count: counts.schools.blocked });
    }

    return { ...counts, indexing, alerts, generatedAt: new Date() };
  }
}
