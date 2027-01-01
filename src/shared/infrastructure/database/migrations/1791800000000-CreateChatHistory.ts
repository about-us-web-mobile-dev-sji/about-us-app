import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Conversation history (cahier des charges §4.3). */
export class CreateChatHistory1791800000000 implements MigrationInterface {
  name = 'CreateChatHistory1791800000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE SCHEMA IF NOT EXISTS chat`);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS chat.conversations (
        id uuid PRIMARY KEY,
        user_id uuid NOT NULL,
        title varchar(255) NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_conversations_user_updated
      ON chat.conversations (user_id, updated_at)
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS chat.messages (
        id uuid PRIMARY KEY,
        conversation_id uuid NOT NULL REFERENCES chat.conversations(id) ON DELETE CASCADE,
        role varchar(8) NOT NULL CHECK (role IN ('user', 'model')),
        content text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        model varchar(128) NULL,
        params jsonb NOT NULL DEFAULT '{}'::jsonb,
        allowed_espace_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
        "references" jsonb NOT NULL DEFAULT '[]'::jsonb,
        saved boolean NOT NULL DEFAULT false,
        reported_at timestamptz NULL,
        report_reason text NULL
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_messages_conversation_created
      ON chat.messages (conversation_id, created_at)
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS chat.messages`);
    await queryRunner.query(`DROP TABLE IF EXISTS chat.conversations`);
    await queryRunner.query(`DROP SCHEMA IF EXISTS chat`);
  }
}
