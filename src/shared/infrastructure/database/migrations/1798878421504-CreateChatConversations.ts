import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateChatConversations1798878421504 implements MigrationInterface {
  name = 'CreateChatConversations1798878421504';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('CREATE SCHEMA IF NOT EXISTS chat');
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS chat.conversations (
        id uuid PRIMARY KEY,
        user_id text NOT NULL,
        title varchar(120) NOT NULL,
        message_count integer NOT NULL DEFAULT 0,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS IDX_chat_conversations_user_updated
      ON chat.conversations (user_id, updated_at DESC)
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS chat.messages (
        id uuid PRIMARY KEY,
        conversation_id uuid NOT NULL REFERENCES chat.conversations(id) ON DELETE CASCADE,
        sequence integer NOT NULL,
        role varchar(8) NOT NULL CHECK (role IN ('user', 'model')),
        content text NOT NULL,
        resource_id uuid NULL,
        resource_name varchar(512) NULL,
        sources text NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT UQ_chat_messages_conversation_sequence
          UNIQUE (conversation_id, sequence)
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS IDX_chat_messages_conversation
      ON chat.messages (conversation_id, sequence)
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS chat.messages');
    await queryRunner.query('DROP TABLE IF EXISTS chat.conversations');
    await queryRunner.query('DROP SCHEMA IF EXISTS chat');
  }
}
