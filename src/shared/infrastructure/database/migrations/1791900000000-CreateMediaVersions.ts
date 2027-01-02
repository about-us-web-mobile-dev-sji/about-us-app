import type { MigrationInterface, QueryRunner } from 'typeorm';

/** History of replaced document versions (cahier des charges §4.1, §4.5). */
export class CreateMediaVersions1791900000000 implements MigrationInterface {
  name = 'CreateMediaVersions1791900000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS mediatheque.media_versions (
        id uuid PRIMARY KEY,
        media_id uuid NOT NULL REFERENCES mediatheque.medias(id),
        version varchar(64) NOT NULL,
        nom varchar(255) NOT NULL,
        url text NOT NULL,
        taille bigint NOT NULL,
        type_fichier varchar(255) NOT NULL,
        categorie varchar(32) NOT NULL,
        storage_key varchar(512) NOT NULL,
        created_at timestamptz NOT NULL,
        replaced_at timestamptz NOT NULL,
        replaced_by uuid NULL
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_media_versions_media
      ON mediatheque.media_versions (media_id, replaced_at)
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS mediatheque.media_versions`);
  }
}
