import { randomUUID, type UUID } from 'node:crypto';
import { IsNull, LessThan, Not, type Repository } from 'typeorm';
import type {
  PaginatedResult,
  PaginationParams,
} from '../../../../shared/domain/pagination.js';
import type {
  Conversation,
  ConversationMessage,
  NewConversationMessage,
  ReportedAnswer,
} from '../../domain/entities/conversation.js';
import type { ConversationRepository } from '../../domain/repositories/i-conversation.repository.js';
import { ConversationMessageOrmEntity } from './typeorm/conversation-message.entity.js';
import { ConversationOrmEntity } from './typeorm/conversation.entity.js';

export class TypeormConversationRepository implements ConversationRepository {
  constructor(
    private readonly conversations: Repository<ConversationOrmEntity>,
    private readonly messages: Repository<ConversationMessageOrmEntity>,
  ) {}

  async create(userId: UUID, title: string): Promise<Conversation> {
    const saved = await this.conversations.save(
      this.conversations.create({ id: randomUUID(), userId, title }),
    );
    return toConversation(saved);
  }

  async findById(id: UUID): Promise<Conversation | null> {
    const entity = await this.conversations.findOneBy({
      id,
      deletedAt: IsNull(),
    });
    return entity ? toConversation(entity) : null;
  }

  async touch(id: UUID): Promise<void> {
    await this.conversations.update({ id }, { updatedAt: new Date() });
  }

  async rename(id: UUID, title: string): Promise<Conversation> {
    return this.change(id, { title });
  }

  async setPinned(id: UUID, pinned: boolean): Promise<Conversation> {
    return this.change(id, { pinnedAt: pinned ? new Date() : null });
  }

  async delete(id: UUID): Promise<void> {
    await this.change(id, { deletedAt: new Date() });
  }

  /** Updates a conversation without moving it in the list (updated_at is kept). */
  private async change(
    id: UUID,
    values: Partial<
      Pick<ConversationOrmEntity, 'title' | 'pinnedAt' | 'deletedAt'>
    >,
  ): Promise<Conversation> {
    await this.conversations
      .createQueryBuilder()
      .update()
      .set({ ...values, updatedAt: () => 'updated_at' })
      .where('id = :id', { id })
      .execute();
    return toConversation(await this.conversations.findOneByOrFail({ id }));
  }

  async listByUser(
    userId: UUID,
    { page, limit }: PaginationParams,
  ): Promise<PaginatedResult<Conversation>> {
    const [entities, total] = await this.conversations.findAndCount({
      where: { userId, deletedAt: IsNull() },
      order: {
        pinnedAt: { direction: 'DESC', nulls: 'LAST' },
        updatedAt: 'DESC',
      },
      skip: (page - 1) * limit,
      take: limit,
    });
    return {
      items: entities.map(toConversation),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async messagesOf(conversationId: UUID): Promise<ConversationMessage[]> {
    const entities = await this.messages.find({
      where: { conversationId },
      order: { createdAt: 'ASC' },
    });
    return entities.map(toMessage);
  }

  async addMessage(
    message: NewConversationMessage,
  ): Promise<ConversationMessage> {
    const saved = await this.messages.save(
      this.messages.create({
        ...message,
        id: randomUUID(),
        saved: false,
        reportedAt: null,
        reportReason: null,
      }),
    );
    return toMessage(saved);
  }

  async deleteMessagesFrom(message: ConversationMessage): Promise<void> {
    // Compared in SQL: created_at keeps microseconds, a JavaScript Date does not.
    await this.messages
      .createQueryBuilder()
      .delete()
      .where('conversation_id = :conversationId', {
        conversationId: message.conversationId,
      })
      .andWhere(
        'created_at >= (SELECT m.created_at FROM chat.messages m WHERE m.id = :id)',
        { id: message.id },
      )
      .execute();
  }

  async findMessage(id: UUID): Promise<ConversationMessage | null> {
    const entity = await this.messages.findOneBy({ id });
    return entity ? toMessage(entity) : null;
  }

  async saveMessage(
    message: ConversationMessage,
  ): Promise<ConversationMessage> {
    return toMessage(await this.messages.save(this.messages.create(message)));
  }
  async listReported({
    page,
    limit,
  }: PaginationParams): Promise<PaginatedResult<ReportedAnswer>> {
    const [answers, total] = await this.messages.findAndCount({
      where: { reportedAt: Not(IsNull()) },
      order: { reportedAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    const items: ReportedAnswer[] = [];
    for (const answer of answers) {
      const [question, conversation] = await Promise.all([
        this.messages.findOne({
          where: {
            conversationId: answer.conversationId,
            role: 'user',
            createdAt: LessThan(answer.createdAt),
          },
          order: { createdAt: 'DESC' },
        }),
        this.conversations.findOneBy({ id: answer.conversationId }),
      ]);
      items.push({
        answer: toMessage(answer),
        question: question?.content ?? null,
        userId: conversation?.userId ?? answer.conversationId,
        conversationTitle: conversation?.title ?? '',
      });
    }
    return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
  }
}

function toConversation(entity: ConversationOrmEntity): Conversation {
  return {
    id: entity.id,
    userId: entity.userId,
    title: entity.title,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
    pinnedAt: entity.pinnedAt ?? null,
  };
}

function toMessage(entity: ConversationMessageOrmEntity): ConversationMessage {
  return {
    id: entity.id,
    conversationId: entity.conversationId,
    role: entity.role,
    content: entity.content,
    createdAt: entity.createdAt,
    model: entity.model,
    params: entity.params ?? {},
    allowedEspaceIds: entity.allowedEspaceIds ?? [],
    references: entity.references ?? [],
    saved: entity.saved,
    reportedAt: entity.reportedAt,
    reportReason: entity.reportReason,
  };
}
