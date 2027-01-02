import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * School memberships:
 * - `outside_domains`: an external person admitted by an administrator keeps
 *   access although its address is outside the school's allowed domains;
 * - one membership per person and school. The index is only created when the
 *   table holds no duplicate: otherwise start-up goes on, with a warning, and the
 *   duplicates must be merged by hand first.
 */
export class MembershipDomainsAndUniqueness1792600000000 implements MigrationInterface {
  name = 'MembershipDomainsAndUniqueness1792600000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE IF EXISTS school.school_memberships
        ADD COLUMN IF NOT EXISTS outside_domains boolean NOT NULL DEFAULT false
    `);
    await queryRunner.query(`
      DO $$
      BEGIN
        IF to_regclass('school.school_memberships') IS NULL THEN
          RETURN;
        END IF;
        IF EXISTS (
          SELECT 1 FROM school.school_memberships
           GROUP BY school_id, user_id HAVING count(*) > 1
        ) THEN
          RAISE WARNING 'school_memberships has duplicates: unique index not created';
        ELSE
          CREATE UNIQUE INDEX IF NOT EXISTS uq_school_memberships_school_user
            ON school.school_memberships (school_id, user_id);
        END IF;
      END $$
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS school.uq_school_memberships_school_user`,
    );
    await queryRunner.query(
      `ALTER TABLE IF EXISTS school.school_memberships DROP COLUMN IF EXISTS outside_domains`,
    );
  }
}
