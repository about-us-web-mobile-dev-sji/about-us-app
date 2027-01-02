import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Logical deletion of medias (cahier des charges §4.1). */
export class AddMediaDeletedAt1791700000000 implements MigrationInterface {
  name = 'AddMediaDeletedAt1791700000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE mediatheque.medias
      ADD COLUMN IF NOT EXISTS deleted_at timestamptz NULL
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE mediatheque.medias DROP COLUMN IF EXISTS deleted_at
    `);
  }
}
