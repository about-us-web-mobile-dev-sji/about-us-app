import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Hash chain of the audit journal (cahier des charges §4.5, non-répudiation).
 * The event_logs table may not exist yet on a fresh database: synchronize then
 * creates it with these columns.
 */
export class AddAuditChain1792000000000 implements MigrationInterface {
  name = 'AddAuditChain1792000000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE IF EXISTS event.event_logs
        ADD COLUMN IF NOT EXISTS "sequence" bigint NULL,
        ADD COLUMN IF NOT EXISTS "previousHash" text NULL,
        ADD COLUMN IF NOT EXISTS "hash" text NULL
    `);
    await queryRunner.query(`
      DO $$
      BEGIN
        IF to_regclass('event.event_logs') IS NOT NULL THEN
          CREATE UNIQUE INDEX IF NOT EXISTS uq_event_logs_sequence ON event.event_logs ("sequence");
        END IF;
      END $$
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS event.uq_event_logs_sequence`,
    );
    await queryRunner.query(`
      ALTER TABLE IF EXISTS event.event_logs
        DROP COLUMN IF EXISTS "hash",
        DROP COLUMN IF EXISTS "previousHash",
        DROP COLUMN IF EXISTS "sequence"
    `);
  }
}
