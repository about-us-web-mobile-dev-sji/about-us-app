import type { UUID } from 'node:crypto';
import type { PaginatedResult, PaginationParams } from '../../../../shared/domain/pagination.js';
import type {
  ReportedAnswer,
  Conversation,
  ConversationMessage,
  NewConversationMessage,
} from '../entities/conversation.js';

export const CONVERSATION_REPOSITORY = Symbol('CONVERSATION_REPOSITORY');

export interface ConversationRepository {
  create(userId: UUID, title: string): Promise<Conversation>;
  findById(id: UUID): Promise<Conversation | null>;
  touch(id: UUID): Promise<void>;
  listByUser(userId: UUID, pagination: PaginationParams): Promise<PaginatedResult<Conversation>>;
  messagesOf(conversationId: UUID): Promise<ConversationMessage[]>;
  addMessage(message: NewConversationMessage): Promise<ConversationMessage>;
  findMessage(id: UUID): Promise<ConversationMessage | null>;
  saveMessage(message: ConversationMessage): Promise<ConversationMessage>;
  /** Reported answers, most recent report first, each with the question that preceded it. */
  listReported(pagination: PaginationParams): Promise<PaginatedResult<ReportedAnswer>>;
}
