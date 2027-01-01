import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Google Workspace domains allowed per school (cahier des charges §4.6).
 * On a fresh database the table is created later by synchronize, with the column.
 */
export class AddSchoolAllowedDomains1792100000000 implements MigrationInterface {
  name = 'AddSchoolAllowedDomains1792100000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE IF EXISTS school.schools
        ADD COLUMN IF NOT EXISTS allowed_domains jsonb NOT NULL DEFAULT '[]'::jsonb
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE IF EXISTS school.schools DROP COLUMN IF EXISTS allowed_domains
    `);
  }
}
