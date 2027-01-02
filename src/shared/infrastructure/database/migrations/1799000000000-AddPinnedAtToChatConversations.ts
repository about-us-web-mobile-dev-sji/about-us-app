import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPinnedAtToChatConversations1799000000000 implements MigrationInterface {
  name = 'AddPinnedAtToChatConversations1799000000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE chat.conversations ADD COLUMN IF NOT EXISTS pinned_at timestamptz NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS IDX_chat_conversations_user_pinned_updated ON chat.conversations (user_id, pinned_at DESC NULLS LAST, updated_at DESC)`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP INDEX IF EXISTS chat.IDX_chat_conversations_user_pinned_updated',
    );
    await queryRunner.query(
      `ALTER TABLE chat.conversations DROP COLUMN IF EXISTS pinned_at`,
    );
  }
}
