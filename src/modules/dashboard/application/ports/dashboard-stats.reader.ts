export const DASHBOARD_STATS_READER = Symbol('DASHBOARD_STATS_READER');
export const INDEXING_STATS_GATEWAY = Symbol('INDEXING_STATS_GATEWAY');

export interface PlatformCounts {
  schools: { total: number; active: number; blocked: number; inactive: number };
  users: { total: number; active: number; suspended: number };
  spaces: { total: number; archived: number };
  documents: { total: number; byCategorie: Record<string, number> };
  conversations: { total: number; questionsLast7Days: number };
  reportedAnswers: { total: number; last7Days: number };
}

/** Read model over the platform's tables: counts only, no entity is loaded. */
export interface DashboardStatsReader {
  counts(): Promise<PlatformCounts>;
}

export interface IndexingCounts {
  pending: number;
  processing: number;
  indexed: number;
  failed: number;
  deleted: number;
}

export interface IndexingStatsGateway {
  /** Null when the AI service is not configured or unreachable. */
  counts(): Promise<IndexingCounts | null>;
}
