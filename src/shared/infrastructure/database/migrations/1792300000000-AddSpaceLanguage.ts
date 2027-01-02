import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Main language of a space (cahier des charges §4.1). On a fresh database the
 * table is created later by synchronize, with the column.
 */
export class AddSpaceLanguage1792300000000 implements MigrationInterface {
  name = 'AddSpaceLanguage1792300000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE IF EXISTS spaces.spaces
        ADD COLUMN IF NOT EXISTS langue varchar(8) NOT NULL DEFAULT 'fr'
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE IF EXISTS spaces.spaces DROP COLUMN IF EXISTS langue`);
  }
}
