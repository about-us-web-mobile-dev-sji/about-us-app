import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import type { UUID } from 'node:crypto';
import {
  CHAT_CONVERSATION_REPOSITORY,
  type ChatConversationRepository,
} from '../../../domain/repositories/chat-conversation.repository.js';

@Injectable()
export class RenameChatConversation {
  constructor(
    @Inject(CHAT_CONVERSATION_REPOSITORY)
    private readonly conversations: ChatConversationRepository,
  ) {}

  execute(userId: string, conversationId: UUID, title: string) {
    const normalizedTitle = title.trim();
    if (!normalizedTitle) {
      throw new BadRequestException('Le nom de la conversation est obligatoire.');
    }
    return this.conversations.rename(userId, conversationId, normalizedTitle);
  }
}
