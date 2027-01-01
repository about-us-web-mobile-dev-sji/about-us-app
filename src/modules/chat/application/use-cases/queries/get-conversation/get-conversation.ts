import type { UUID } from 'node:crypto';
import type { MediaRepository } from '../../../../../mediatheque/domain/repositories/i-media.repository.js';
import type { ReadableSpacesResolver } from '../../../../../spaces/application/services/readable-spaces.resolver.js';
import type { GlobalRole } from '../../../../../user/domain/enum/global-role.enum.js';
import type { Conversation, ConversationMessage } from '../../../../domain/entities/conversation.js';
import { ConversationNotFoundException } from '../../../../domain/exceptions/conversation-not-found.exception.js';
import type { ConversationRepository } from '../../../../domain/repositories/i-conversation.repository.js';
import type { AiChatReference } from '../../../gateways/i-ai-chat.gateway.js';

export type ReferenceView = AiChatReference & {
  /** False when the source was deleted or is no longer in the user's scope (§4.7). */
  available: boolean;
};

export type MessageView = Omit<ConversationMessage, 'references'> & {
  references: ReferenceView[];
};

export interface GetConversationOutput {
  conversation: Conversation;
  messages: MessageView[];
}

/**
 * Reads one of the actor's conversations. The answers are kept as generated,
 * but each reference says whether its source is still available to the user.
 */
export class GetConversation {
  constructor(
    private readonly conversations: ConversationRepository,
    private readonly medias: MediaRepository,
    private readonly scope: ReadableSpacesResolver,
  ) {}

  async handle(
    actor: { id: UUID; globalRole: GlobalRole },
    conversationId: UUID,
  ): Promise<GetConversationOutput> {
    const conversation = await this.conversations.findById(conversationId);
    if (!conversation || conversation.userId !== actor.id) throw new ConversationNotFoundException();

    const messages = await this.conversations.messagesOf(conversationId);
    const readable = new Set(await this.scope.resolve(actor.id, actor.globalRole));
    const availability = new Map<string, boolean>();
    for (const reference of messages.flatMap((m) => m.references)) {
      if (availability.has(reference.resourceId)) continue;
      const media = await this.medias.findById(reference.resourceId);
      const espaceId = media && 'espaceId' in media ? media.espaceId : null;
      availability.set(reference.resourceId, Boolean(espaceId && readable.has(espaceId)));
    }

    return {
      conversation,
      messages: messages.map((message) => ({
        ...message,
        references: message.references.map((reference) => ({
          ...reference,
          available: availability.get(reference.resourceId) ?? false,
        })),
      })),
    };
  }
}
