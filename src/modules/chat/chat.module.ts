import { Module } from '@nestjs/common';
import { TypeOrmModule, getRepositoryToken } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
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
import { ReadableSpacesResolver } from '../spaces/application/services/readable-spaces.resolver.js';
import { AI_CHAT, type AiChatGateway } from './application/gateways/i-ai-chat.gateway.js';
import { AskInConversation } from './application/use-cases/commands/ask-in-conversation/ask-in-conversation.js';
import { DeleteConversation } from './application/use-cases/commands/delete-conversation/delete-conversation.js';
import { RenameConversation } from './application/use-cases/commands/rename-conversation/rename-conversation.js';
import { SetConversationPinned } from './application/use-cases/commands/set-conversation-pinned/set-conversation-pinned.js';
import { ReportMessage } from './application/use-cases/commands/report-message/report-message.js';
import { SendChat } from './application/use-cases/commands/send-chat/send-chat.js';
import { SetMessageSaved } from './application/use-cases/commands/set-message-saved/set-message-saved.js';
import { GetConversation } from './application/use-cases/queries/get-conversation/get-conversation.js';
import { UserModule } from '../user/user.module.js';
import { ListReportedAnswers } from './application/use-cases/queries/list-reported-answers/list-reported-answers.js';
import { ListConversations } from './application/use-cases/queries/list-conversations/list-conversations.js';
import {
  CONVERSATION_REPOSITORY,
  type ConversationRepository,
} from './domain/repositories/i-conversation.repository.js';
import { ChatController } from './infrastructure/http/chat.controller.js';
import { HttpAiChat } from './infrastructure/http/http-ai-chat.js';
import { TypeormConversationRepository } from './infrastructure/persistence/typeorm-conversation.repository.js';
import { ConversationMessageOrmEntity } from './infrastructure/persistence/typeorm/conversation-message.entity.js';
import { ConversationOrmEntity } from './infrastructure/persistence/typeorm/conversation.entity.js';

@Module({
  imports: [
    AuthModule,
    UserModule,
    SpacesModule,
    MediathequeModule,
    TypeOrmModule.forFeature([ConversationOrmEntity, ConversationMessageOrmEntity]),
  ],
  controllers: [ChatController],
  providers: [
    {
      provide: AI_CHAT,
      inject: [AI_SERVICE_CONFIG],
      useFactory: (config: AiServiceConfig) => new HttpAiChat(config),
    },
    {
      provide: SendChat,
      inject: [ReadableSpacesResolver, MEDIA_REPOSITORY, AI_CHAT],
      useFactory: (
        scope: ReadableSpacesResolver,
        medias: MediaRepository,
        aiChat: AiChatGateway,
      ) => new SendChat(scope, medias, aiChat),
    },
    {
      provide: CONVERSATION_REPOSITORY,
      inject: [
        getRepositoryToken(ConversationOrmEntity),
        getRepositoryToken(ConversationMessageOrmEntity),
      ],
      useFactory: (
        conversations: Repository<ConversationOrmEntity>,
        messages: Repository<ConversationMessageOrmEntity>,
      ) => new TypeormConversationRepository(conversations, messages),
    },
    {
      provide: AskInConversation,
      inject: [SendChat, CONVERSATION_REPOSITORY],
      useFactory: (sendChat: SendChat, conversations: ConversationRepository) =>
        new AskInConversation(sendChat, conversations),
    },
    {
      provide: ListReportedAnswers,
      inject: [CONVERSATION_REPOSITORY],
      useFactory: (conversations: ConversationRepository) => new ListReportedAnswers(conversations),
    },
    {
      provide: ListConversations,
      inject: [CONVERSATION_REPOSITORY],
      useFactory: (conversations: ConversationRepository) => new ListConversations(conversations),
    },
    {
      provide: GetConversation,
      inject: [CONVERSATION_REPOSITORY, MEDIA_REPOSITORY, ReadableSpacesResolver],
      useFactory: (
        conversations: ConversationRepository,
        medias: MediaRepository,
        scope: ReadableSpacesResolver,
      ) => new GetConversation(conversations, medias, scope),
    },
    {
      provide: SetMessageSaved,
      inject: [CONVERSATION_REPOSITORY],
      useFactory: (conversations: ConversationRepository) => new SetMessageSaved(conversations),
    },
    {
      provide: ReportMessage,
      inject: [CONVERSATION_REPOSITORY],
      useFactory: (conversations: ConversationRepository) => new ReportMessage(conversations),
    },
    {
      provide: RenameConversation,
      inject: [CONVERSATION_REPOSITORY],
      useFactory: (conversations: ConversationRepository) => new RenameConversation(conversations),
    },
    {
      provide: SetConversationPinned,
      inject: [CONVERSATION_REPOSITORY],
      useFactory: (conversations: ConversationRepository) =>
        new SetConversationPinned(conversations),
    },
    {
      provide: DeleteConversation,
      inject: [CONVERSATION_REPOSITORY],
      useFactory: (conversations: ConversationRepository) => new DeleteConversation(conversations),
    },
  ],
})
export class ChatModule {}
