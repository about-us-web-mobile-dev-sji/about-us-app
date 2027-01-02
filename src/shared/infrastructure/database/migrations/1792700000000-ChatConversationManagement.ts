import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Pinning and deleting a conversation (chat.conversations comes from
 * CreateChatHistory1791800000000). The columns are added to the existing table:
 * a `CREATE TABLE IF NOT EXISTS` would do nothing on a database where it
 * already exists. `ALTER TABLE IF EXISTS` is not used either, so that a missing
 * table fails the start-up instead of being recorded as applied.
 *
 * A deleted conversation is hidden from its owner but kept, so that its
 * reported answers and the platform statistics stay intact. The list of one
 * user's conversations keeps using idx_conversations_user_updated: no new index.
 */
export class ChatConversationManagement1792700000000 implements MigrationInterface {
  name = 'ChatConversationManagement1792700000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE chat.conversations
        ADD COLUMN IF NOT EXISTS pinned_at timestamptz NULL,
        ADD COLUMN IF NOT EXISTS deleted_at timestamptz NULL
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE chat.conversations
        DROP COLUMN IF EXISTS deleted_at,
        DROP COLUMN IF EXISTS pinned_at
    `);
  }
}
