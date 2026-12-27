import { Module } from '@nestjs/common';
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
import { ChatController } from './infrastructure/http/chat.controller.js';
import { HttpAiChat } from './infrastructure/http/http-ai-chat.js';

@Module({
  imports: [AuthModule, SpacesModule, MediathequeModule],
  controllers: [ChatController],
  providers: [
    ChatScopeResolver,
    {
      provide: AI_CHAT,
      inject: [AI_SERVICE_CONFIG],
      useFactory: (config: AiServiceConfig) => new HttpAiChat(config),
    },
    {
      provide: SendChat,
      inject: [ChatScopeResolver, MEDIA_REPOSITORY, AI_CHAT],
      useFactory: (
        scope: ChatScopeResolver,
        medias: MediaRepository,
        aiChat: AiChatGateway,
      ) => new SendChat(scope, medias, aiChat),
    },
  ],
})
export class ChatModule {}
