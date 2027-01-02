import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID, type UUID } from 'node:crypto';
import { DataSource, Repository } from 'typeorm';
import type {
  ChatConversation,
  ChatConversationMessage,
  ChatConversationSummary,
  ChatConversationTurn,
} from '../../domain/entities/chat-conversation.js';
import type {
  ChatConversationRepository,
  ReplaceTurnResult,
} from '../../domain/repositories/chat-conversation.repository.js';
import { ChatConversationEntity } from './typeorm/chat-conversation.entity.js';
import { ChatMessageEntity } from './typeorm/chat-message.entity.js';

@Injectable()
export class TypeormChatConversationRepository implements ChatConversationRepository {
  constructor(
    @InjectRepository(ChatConversationEntity)
    private readonly conversations: Repository<ChatConversationEntity>,
    @InjectRepository(ChatMessageEntity)
    private readonly messages: Repository<ChatMessageEntity>,
    private readonly dataSource: DataSource,
  ) {}

  async create(
    userId: string,
    title: string,
    turn: ChatConversationTurn,
  ): Promise<ChatConversation> {
    const id = randomUUID() as UUID;
    return this.dataSource.transaction(async (manager) => {
      const conversations = manager.getRepository(ChatConversationEntity);
      const messages = manager.getRepository(ChatMessageEntity);
      const conversation = await conversations.save(
        conversations.create({ id, userId, title, messageCount: 2 }),
      );
      const savedMessages = await messages.save([
        this.userMessage(messages, id, 0, turn),
        this.modelMessage(messages, id, 1, turn),
      ]);

      return this.toConversation(conversation, savedMessages);
    });
  }

  async appendTurn(
    userId: string,
    conversationId: UUID,
    turn: ChatConversationTurn,
  ): Promise<ReplaceTurnResult | null> {
    return this.dataSource.transaction(async (manager) => {
      const conversations = manager.getRepository(ChatConversationEntity);
      const messages = manager.getRepository(ChatMessageEntity);
      const conversation = await conversations.findOne({
        where: { id: conversationId, userId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!conversation) return null;

      const firstSequence = conversation.messageCount;
      conversation.messageCount += 2;
      await conversations.save(conversation);
      const user = this.userMessage(messages, conversationId, firstSequence, turn);
      const model = this.modelMessage(messages, conversationId, firstSequence + 1, turn);
      await messages.save([user, model]);
      return {
        conversationId,
        userMessageId: user.id,
        modelMessageId: model.id,
      };
    });
  }

  async replaceTurnFromMessage(
    userId: string,
    conversationId: UUID,
    replaceFromMessageId: UUID,
    turn: ChatConversationTurn & { questionCreatedAt: Date; answerCreatedAt: Date },
  ): Promise<ReplaceTurnResult | null> {
    return this.dataSource.transaction(async (manager) => {
      const conversations = manager.getRepository(ChatConversationEntity);
      const messages = manager.getRepository(ChatMessageEntity);
      const conversation = await conversations.findOne({
        where: { id: conversationId, userId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!conversation) return null;

      const target = await messages.findOne({
        where: { id: replaceFromMessageId, conversationId },
      });
      if (!target || target.role !== 'user') return null;

      // Delete this message and every message after it in the same conversation.
      await messages
        .createQueryBuilder()
        .delete()
        .where('conversation_id = :conversationId', { conversationId })
        .andWhere('sequence >= :sequence', { sequence: target.sequence })
        .execute();

      const user = this.userMessage(messages, conversationId, target.sequence, turn);
      const model = this.modelMessage(messages, conversationId, target.sequence + 1, turn);
      await messages.save([user, model]);

      conversation.messageCount = target.sequence + 2;
      await conversations.save(conversation);

      return {
        conversationId,
        userMessageId: user.id,
        modelMessageId: model.id,
      };
    });
  }

  async findById(
    userId: string,
    conversationId: UUID,
  ): Promise<ChatConversation | null> {
    const conversation = await this.conversations.findOne({
      where: { id: conversationId, userId },
    });
    if (!conversation) return null;

    const messages = await this.messages.find({
      where: { conversationId },
      order: { sequence: 'ASC' },
    });
    return this.toConversation(conversation, messages);
  }

  async findAllForUser(userId: string): Promise<ChatConversationSummary[]> {
    const conversations = await this.conversations
      .createQueryBuilder('conversation')
      .where('conversation.userId = :userId', { userId })
      .orderBy('CASE WHEN conversation.pinned_at IS NULL THEN 1 ELSE 0 END', 'ASC')
      .addOrderBy('conversation.pinned_at', 'DESC')
      .addOrderBy('conversation.updated_at', 'DESC')
      .getMany();
    return conversations.map((conversation) => this.toSummary(conversation));
  }

  async rename(
    userId: string,
    conversationId: UUID,
    title: string,
  ): Promise<ChatConversationSummary | null> {
    const result = await this.conversations.update(
      { id: conversationId, userId },
      { title, updatedAt: new Date() },
    );
    if (!result.affected) return null;

    const conversation = await this.conversations.findOne({
      where: { id: conversationId, userId },
    });
    return conversation ? this.toSummary(conversation) : null;
  }

  async delete(userId: string, conversationId: UUID): Promise<boolean> {
    const result = await this.conversations.delete({ id: conversationId, userId });
    return (result.affected ?? 0) > 0;
  }

  async setPinned(
    userId: string,
    conversationId: UUID,
    pinned: boolean,
  ): Promise<ChatConversationSummary | null> {
    const updatedRows = await this.dataSource.query(
      `UPDATE chat.conversations
       SET pinned_at = $1
       WHERE id = $2 AND user_id = $3
       RETURNING id`,
      [pinned ? new Date() : null, conversationId, userId],
    );
    if (updatedRows.length === 0) return null;

    const conversation = await this.conversations.findOne({
      where: { id: conversationId, userId },
    });
    return conversation ? this.toSummary(conversation) : null;
  }

  private userMessage(
    repository: Repository<ChatMessageEntity>,
    conversationId: UUID,
    sequence: number,
    turn: ChatConversationTurn,
  ) {
    return repository.create({
      id: randomUUID() as UUID,
      conversationId,
      sequence,
      role: 'user',
      content: turn.question,
      ...(turn.questionCreatedAt ? { createdAt: turn.questionCreatedAt } : {}),
      resourceId: turn.resourceId ?? null,
      resourceName: turn.resourceName ?? null,
      sources: null,
    });
  }

  private modelMessage(
    repository: Repository<ChatMessageEntity>,
    conversationId: UUID,
    sequence: number,
    turn: ChatConversationTurn,
  ) {
    return repository.create({
      id: randomUUID() as UUID,
      conversationId,
      sequence,
      role: 'model',
      content: turn.answer,
      ...(turn.answerCreatedAt ? { createdAt: turn.answerCreatedAt } : {}),
      resourceId: null,
      resourceName: null,
      sources: turn.sources ?? null,
    });
  }

  private toConversation(
    conversation: ChatConversationEntity,
    messages: ChatMessageEntity[],
  ): ChatConversation {
    return {
      ...this.toSummary(conversation),
      createdAt: conversation.createdAt,
      messages: messages.map((message): ChatConversationMessage => ({
        id: message.id,
        role: message.role,
        content: message.content,
        createdAt: message.createdAt,
        ...(message.resourceId ? { resourceId: message.resourceId } : {}),
        ...(message.resourceName ? { resourceName: message.resourceName } : {}),
        ...(message.sources ? { sources: message.sources } : {}),
      })),
    };
  }

  private toSummary(conversation: ChatConversationEntity): ChatConversationSummary {
    return {
      id: conversation.id,
      title: conversation.title,
      updatedAt: conversation.updatedAt,
      pinnedAt: conversation.pinnedAt ?? null,
    };
  }
}
