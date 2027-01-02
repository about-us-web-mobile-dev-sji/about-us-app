import { Inject, Injectable } from '@nestjs/common';
import type { UUID } from 'node:crypto';
import {
  CHAT_CONVERSATION_REPOSITORY,
  type ChatConversationRepository,
} from '../../../domain/repositories/chat-conversation.repository.js';

@Injectable()
export class SetChatConversationPinned {
  constructor(
    @Inject(CHAT_CONVERSATION_REPOSITORY)
    private readonly conversations: ChatConversationRepository,
  ) {}

  execute(userId: string, conversationId: UUID, pinned: boolean) {
    return this.conversations.setPinned(userId, conversationId, pinned);
  }
}
