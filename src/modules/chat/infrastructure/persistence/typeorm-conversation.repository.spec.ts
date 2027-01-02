import { randomUUID, type UUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CreateChatHistory1791800000000 } from '../../../../shared/infrastructure/database/migrations/1791800000000-CreateChatHistory.js';
import { ChatConversationManagement1792700000000 } from '../../../../shared/infrastructure/database/migrations/1792700000000-ChatConversationManagement.js';
import { createTestDatabase } from '../../../../test/postgres-test-utils.js';
import { TypeormConversationRepository } from './typeorm-conversation.repository.js';
import { ConversationMessageOrmEntity } from './typeorm/conversation-message.entity.js';
import { ConversationOrmEntity } from './typeorm/conversation.entity.js';

const ME = randomUUID();

describe.skipIf(!process.env.TEST_DATABASE_URL)(
  'TypeormConversationRepository PostgreSQL',
  () => {
    let db: Awaited<ReturnType<typeof createTestDatabase>>;
    let source: DataSource;
    let repo: TypeormConversationRepository;
    let existingId: UUID;

    beforeEach(async () => {
      db = await createTestDatabase();
      // As in production: the chat tables already hold data when the new migration runs.
      source = new DataSource({
        type: 'postgres',
        ...db.connection,
        entities: [ConversationOrmEntity, ConversationMessageOrmEntity],
        migrations: [CreateChatHistory1791800000000],
      });
      await source.initialize();
      await source.runMigrations();
      existingId = randomUUID();
      await source.query(
        `INSERT INTO chat.conversations (id, user_id, title, updated_at) VALUES ($1, $2, 'Existante', now() - interval '1 day')`,
        [existingId, ME],
      );
      await source.destroy();
      source = new DataSource({
        type: 'postgres',
        ...db.connection,
        entities: [ConversationOrmEntity, ConversationMessageOrmEntity],
        migrations: [
          CreateChatHistory1791800000000,
          ChatConversationManagement1792700000000,
        ],
      });
      await source.initialize();
      await source.runMigrations();
      await source.runMigrations(); // idempotent: nothing left to apply
      repo = new TypeormConversationRepository(
        source.getRepository(ConversationOrmEntity),
        source.getRepository(ConversationMessageOrmEntity),
      );
    });

    afterEach(async () => {
      if (source?.isInitialized) await source.destroy();
      await db?.cleanup();
    });

    it('ajoute pinned_at et deleted_at à la table existante, sans toucher aux données', async () => {
      const columns: { column_name: string }[] = await source.query(
        `SELECT column_name FROM information_schema.columns WHERE table_schema = 'chat' AND table_name = 'conversations'`,
      );
      expect(columns.map((c) => c.column_name)).toEqual(
        expect.arrayContaining(['pinned_at', 'deleted_at']),
      );
      expect(await repo.findById(existingId)).toMatchObject({
        title: 'Existante',
        pinnedAt: null,
      });
    });

    it('épingle, renomme et supprime sans changer la date du dernier échange', async () => {
      const recent = await repo.create(ME, 'Récente');
      const before = (await repo.findById(existingId))!.updatedAt;

      expect(
        (await repo.listByUser(ME, { page: 1, limit: 10 })).items.map(
          (c) => c.title,
        ),
      ).toEqual(['Récente', 'Existante']);

      const pinned = await repo.setPinned(existingId, true);
      const renamed = await repo.rename(existingId, 'Renommée');
      expect(pinned.pinnedAt).toBeInstanceOf(Date);
      expect(renamed.updatedAt).toEqual(before);
      expect(
        (await repo.listByUser(ME, { page: 1, limit: 10 })).items.map(
          (c) => c.title,
        ),
      ).toEqual(['Renommée', 'Récente']);

      await repo.delete(recent.id);
      expect(await repo.findById(recent.id)).toBeNull();
      expect((await repo.listByUser(ME, { page: 1, limit: 10 })).total).toBe(1);
    });

    it('efface une question et tout ce qui la suit, mais rien avant', async () => {
      const conversation = await repo.create(ME, 'Q');
      const add = (
        conversationId: UUID,
        role: 'user' | 'model',
        content: string,
      ) =>
        repo.addMessage({
          conversationId,
          role,
          content,
          model: null,
          params: {},
          allowedEspaceIds: [],
          references: [],
        });
      await add(conversation.id, 'user', 'Q1');
      await add(conversation.id, 'model', 'R1');
      const q2 = await add(conversation.id, 'user', 'Q2');
      await add(conversation.id, 'model', 'R2');
      const elsewhere = await repo.create(ME, 'Autre');
      await add(elsewhere.id, 'user', 'Ailleurs');

      await repo.deleteMessagesFrom(q2);

      expect(
        (await repo.messagesOf(conversation.id)).map((m) => m.content),
      ).toEqual(['Q1', 'R1']);
      expect(await repo.messagesOf(elsewhere.id)).toHaveLength(1);
    });

    it('garde une réponse signalée d’une conversation supprimée dans le suivi', async () => {
      const conversation = await repo.create(ME, 'Signalée');
      const answer = await repo.addMessage({
        conversationId: conversation.id,
        role: 'model',
        content: 'Faux',
        model: null,
        params: {},
        allowedEspaceIds: [],
        references: [],
      });
      await repo.saveMessage({
        ...answer,
        reportedAt: new Date(),
        reportReason: 'x',
      });

      await repo.delete(conversation.id);

      const reported = await repo.listReported({ page: 1, limit: 10 });
      expect(reported.items[0]).toMatchObject({
        userId: ME,
        conversationTitle: 'Signalée',
      });
    });
  },
);
