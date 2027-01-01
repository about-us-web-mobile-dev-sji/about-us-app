import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Space a school invitation also opens: set when a space manager invites
 * someone, who joins the school and that space on acceptance. On a fresh
 * database the table is created later by synchronize, with the column.
 */
export class AddInvitationSpace1792400000000 implements MigrationInterface {
  name = 'AddInvitationSpace1792400000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE IF EXISTS school.school_invitations
        ADD COLUMN IF NOT EXISTS space_id uuid NULL
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE IF EXISTS school.school_invitations DROP COLUMN IF EXISTS space_id`,
    );
  }
}
