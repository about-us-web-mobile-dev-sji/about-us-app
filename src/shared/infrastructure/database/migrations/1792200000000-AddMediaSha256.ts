import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Content fingerprint of each media, to detect duplicates (cahier des charges §5.2). */
export class AddMediaSha2561792200000000 implements MigrationInterface {
  name = 'AddMediaSha2561792200000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE mediatheque.medias
      ADD COLUMN IF NOT EXISTS sha256 varchar(64) NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_medias_espace_sha256
      ON mediatheque.medias (espace_id, sha256)
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS mediatheque.idx_medias_espace_sha256`);
    await queryRunner.query(`ALTER TABLE mediatheque.medias DROP COLUMN IF EXISTS sha256`);
  }
}
