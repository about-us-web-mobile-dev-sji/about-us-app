import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module.js';
import {
  AI_SERVICE_CONFIG,
  type AiServiceConfig,
} from '../mediatheque/infrastructure/ai-service.config.js';
import {
  MEDIA_REPOSITORY,
  type MediaRepository,
} from '../mediatheque/domain/repositories/i-media.repository.js';
import { MediathequeModule } from '../mediatheque/mediatheque.module.js';
import { SpacesModule } from '../spaces/spaces.module.js';
import { AI_CHAT, type AiChatGateway } from './application/gateways/i-ai-chat.gateway.js';
import { ChatScopeResolver } from './application/services/chat-scope.resolver.js';
import { SendChat } from './application/use-cases/commands/send-chat/send-chat.js';
import { RenameChatConversation } from './application/use-cases/commands/rename-chat-conversation.js';
import { DeleteChatConversation } from './application/use-cases/commands/delete-chat-conversation.js';
import { SetChatConversationPinned } from './application/use-cases/commands/set-chat-conversation-pinned.js';
import { GetChatConversation } from './application/use-cases/queries/get-chat-conversation.js';
import { ListChatConversations } from './application/use-cases/queries/list-chat-conversations.js';
import { ChatController } from './infrastructure/http/chat.controller.js';
import { HttpAiChat } from './infrastructure/http/http-ai-chat.js';
import {
  CHAT_CONVERSATION_REPOSITORY,
  type ChatConversationRepository,
} from './domain/repositories/chat-conversation.repository.js';
import { TypeormChatConversationRepository } from './infrastructure/persistence/typeorm-chat-conversation.repository.js';
import { ChatConversationEntity } from './infrastructure/persistence/typeorm/chat-conversation.entity.js';
import { ChatMessageEntity } from './infrastructure/persistence/typeorm/chat-message.entity.js';

@Module({
  imports: [
    AuthModule,
    SpacesModule,
    MediathequeModule,
    TypeOrmModule.forFeature([ChatConversationEntity, ChatMessageEntity]),
  ],
  controllers: [ChatController],
  providers: [
    ChatScopeResolver,
    ListChatConversations,
    GetChatConversation,
    RenameChatConversation,
    DeleteChatConversation,
    SetChatConversationPinned,
    {
      provide: CHAT_CONVERSATION_REPOSITORY,
      useClass: TypeormChatConversationRepository,
    },
    {
      provide: AI_CHAT,
      inject: [AI_SERVICE_CONFIG],
      useFactory: (config: AiServiceConfig) => new HttpAiChat(config),
    },
    {
      provide: SendChat,
      inject: [
        ChatScopeResolver,
        MEDIA_REPOSITORY,
        AI_CHAT,
        CHAT_CONVERSATION_REPOSITORY,
      ],
      useFactory: (
        scope: ChatScopeResolver,
        medias: MediaRepository,
        aiChat: AiChatGateway,
        conversations: ChatConversationRepository,
      ) => new SendChat(scope, medias, aiChat, conversations),
    },
  ],
})
export class ChatModule {}
