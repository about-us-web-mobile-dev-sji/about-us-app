import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Several migrations start with `ALTER TABLE IF EXISTS`: on a database where the
 * table did not exist yet when they ran, they did nothing but were still recorded
 * as applied. The table was created later, without the column, and the entity
 * then fails (seen in production: `column SchoolEntity.allowed_domains does not exist`).
 * This migration applies those columns again; every statement is idempotent.
 */
export class RepairSkippedColumns1792500000000 implements MigrationInterface {
  name = 'RepairSkippedColumns1792500000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE IF EXISTS school.schools
        ADD COLUMN IF NOT EXISTS allowed_domains jsonb NOT NULL DEFAULT '[]'::jsonb
    `);
    await queryRunner.query(`
      ALTER TABLE IF EXISTS school.school_invitations
        ADD COLUMN IF NOT EXISTS space_id uuid NULL
    `);
    await queryRunner.query(`
      ALTER TABLE IF EXISTS spaces.spaces
        ADD COLUMN IF NOT EXISTS langue varchar(8) NOT NULL DEFAULT 'fr'
    `);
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

  async down(): Promise<void> {
    // Nothing to undo: the columns belong to the earlier migrations.
  }
}
