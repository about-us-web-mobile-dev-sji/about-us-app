import { randomUUID, type UUID } from 'node:crypto';
import type { PaginatedResult, PaginationParams } from '../../../../shared/domain/pagination.js';
import type {
  Conversation,
  ConversationMessage,
  NewConversationMessage,
  ReportedAnswer,
} from '../../domain/entities/conversation.js';
import type { ConversationRepository } from '../../domain/repositories/i-conversation.repository.js';

/** Test double: keeps conversations and messages in memory, in insertion order. */
export class InMemoryConversationRepository implements ConversationRepository {
  readonly conversations: Conversation[] = [];
  readonly messages: ConversationMessage[] = [];
  private clock = 0;

  private now(): Date {
    return new Date(Date.UTC(2027, 0, 1) + this.clock++ * 1000);
  }

  async create(userId: UUID, title: string): Promise<Conversation> {
    const now = this.now();
    const conversation = { id: randomUUID(), userId, title, createdAt: now, updatedAt: now };
    this.conversations.push(conversation);
    return conversation;
  }

  async findById(id: UUID): Promise<Conversation | null> {
    return this.conversations.find((c) => c.id === id) ?? null;
  }

  async touch(id: UUID): Promise<void> {
    const conversation = this.conversations.find((c) => c.id === id);
    if (conversation) conversation.updatedAt = this.now();
  }

  async listByUser(userId: UUID, { page, limit }: PaginationParams): Promise<PaginatedResult<Conversation>> {
    const own = this.conversations
      .filter((c) => c.userId === userId)
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
    return {
      items: own.slice((page - 1) * limit, page * limit),
      total: own.length,
      page,
      limit,
      totalPages: Math.ceil(own.length / limit),
    };
  }

  async messagesOf(conversationId: UUID): Promise<ConversationMessage[]> {
    return this.messages.filter((m) => m.conversationId === conversationId);
  }

  async addMessage(message: NewConversationMessage): Promise<ConversationMessage> {
    const saved: ConversationMessage = {
      ...message,
      id: randomUUID(),
      createdAt: this.now(),
      saved: false,
      reportedAt: null,
      reportReason: null,
    };
    this.messages.push(saved);
    return saved;
  }

  async findMessage(id: UUID): Promise<ConversationMessage | null> {
    return this.messages.find((m) => m.id === id) ?? null;
  }

  async saveMessage(message: ConversationMessage): Promise<ConversationMessage> {
    const index = this.messages.findIndex((m) => m.id === message.id);
    this.messages[index] = message;
    return message;
  }

  async listReported({ page, limit }: PaginationParams): Promise<PaginatedResult<ReportedAnswer>> {
    const reported = this.messages
      .filter((m) => m.reportedAt)
      .sort((a, b) => b.reportedAt!.getTime() - a.reportedAt!.getTime());
    const items = reported.slice((page - 1) * limit, page * limit).map((answer) => {
      const conversation = this.conversations.find((c) => c.id === answer.conversationId)!;
      const question = this.messages
        .filter((m) => m.conversationId === answer.conversationId && m.role === 'user' && m.createdAt < answer.createdAt)
        .at(-1);
      return { answer, question: question?.content ?? null, userId: conversation.userId, conversationTitle: conversation.title };
    });
    return { items, total: reported.length, page, limit, totalPages: Math.ceil(reported.length / limit) };
  }
}
