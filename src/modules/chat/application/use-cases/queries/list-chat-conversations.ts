import { Inject, Injectable } from '@nestjs/common';
import {
  CHAT_CONVERSATION_REPOSITORY,
  type ChatConversationRepository,
} from '../../../domain/repositories/chat-conversation.repository.js';

@Injectable()
export class ListChatConversations {
  constructor(
    @Inject(CHAT_CONVERSATION_REPOSITORY)
    private readonly conversations: ChatConversationRepository,
  ) {}

  execute(userId: string) {
    return this.conversations.findAllForUser(userId);
  }
}
