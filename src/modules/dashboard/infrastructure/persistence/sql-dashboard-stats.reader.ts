import type { DataSource } from 'typeorm';
import type {
  DashboardStatsReader,
  PlatformCounts,
} from '../../application/ports/dashboard-stats.reader.js';

type Row = Record<string, string | number | null>;
const n = (value: string | number | null | undefined) => Number(value ?? 0);

/** Aggregate queries over the other modules' tables (read-only). */
export class SqlDashboardStatsReader implements DashboardStatsReader {
  constructor(private readonly dataSource: DataSource) {}

  private async one(sql: string): Promise<Row> {
    const rows = (await this.dataSource.query(sql)) as Row[];
    return rows[0] ?? {};
  }

  async counts(): Promise<PlatformCounts> {
    const [schools, users, spaces, documents, categories, conversations, reports] = await Promise.all([
      this.one(`
        SELECT count(*) AS total,
               count(*) FILTER (WHERE status = 'ACTIVE') AS active,
               count(*) FILTER (WHERE status = 'BLOCKED') AS blocked,
               count(*) FILTER (WHERE status IN ('INACTIVE', 'SUSPENDED')) AS inactive
        FROM school.schools`),
      this.one(`
        SELECT count(*) AS total,
               count(*) FILTER (WHERE status = 'ACTIVE') AS active,
               count(*) FILTER (WHERE status = 'SUSPENDED') AS suspended
        FROM "user".users`),
      this.one(`
        SELECT count(*) AS total,
               count(*) FILTER (WHERE status = 'ARCHIVED') AS archived
        FROM spaces.spaces WHERE deleted_at IS NULL`),
      this.one(`SELECT count(*) AS total FROM mediatheque.medias WHERE deleted_at IS NULL`),
      this.dataSource.query(`
        SELECT categorie, count(*) AS total
        FROM mediatheque.medias WHERE deleted_at IS NULL
        GROUP BY categorie`) as Promise<Row[]>,
      this.one(`
        SELECT (SELECT count(*) FROM chat.conversations) AS total,
               count(*) FILTER (WHERE role = 'user' AND created_at > now() - interval '7 days') AS recent
        FROM chat.messages`),
      this.one(`
        SELECT count(*) AS total,
               count(*) FILTER (WHERE reported_at > now() - interval '7 days') AS recent
        FROM chat.messages WHERE reported_at IS NOT NULL`),
    ]);

    return {
      schools: {
        total: n(schools.total),
        active: n(schools.active),
        blocked: n(schools.blocked),
        inactive: n(schools.inactive),
      },
      users: { total: n(users.total), active: n(users.active), suspended: n(users.suspended) },
      spaces: { total: n(spaces.total), archived: n(spaces.archived) },
      documents: {
        total: n(documents.total),
        byCategorie: Object.fromEntries(categories.map((row) => [String(row.categorie), n(row.total)])),
      },
      conversations: { total: n(conversations.total), questionsLast7Days: n(conversations.recent) },
      reportedAnswers: { total: n(reports.total), last7Days: n(reports.recent) },
    };
  }
}
