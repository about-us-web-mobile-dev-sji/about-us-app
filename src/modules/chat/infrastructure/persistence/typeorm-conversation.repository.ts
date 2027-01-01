import { randomUUID, type UUID } from 'node:crypto';
import type { Repository } from 'typeorm';
import type { PaginatedResult, PaginationParams } from '../../../../shared/domain/pagination.js';
import type {
  Conversation,
  ConversationMessage,
  NewConversationMessage,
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
    const entity = await this.conversations.findOneBy({ id });
    return entity ? toConversation(entity) : null;
  }

  async touch(id: UUID): Promise<void> {
    await this.conversations.update({ id }, { updatedAt: new Date() });
  }

  async listByUser(
    userId: UUID,
    { page, limit }: PaginationParams,
  ): Promise<PaginatedResult<Conversation>> {
    const [entities, total] = await this.conversations.findAndCount({
      where: { userId },
      order: { updatedAt: 'DESC' },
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

  async addMessage(message: NewConversationMessage): Promise<ConversationMessage> {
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

  async findMessage(id: UUID): Promise<ConversationMessage | null> {
    const entity = await this.messages.findOneBy({ id });
    return entity ? toMessage(entity) : null;
  }

  async saveMessage(message: ConversationMessage): Promise<ConversationMessage> {
    return toMessage(await this.messages.save(this.messages.create(message)));
  }
}

function toConversation(entity: ConversationOrmEntity): Conversation {
  return {
    id: entity.id,
    userId: entity.userId,
    title: entity.title,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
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
