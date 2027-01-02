import type { UUID } from 'node:crypto';
import type { AiChatReference } from '../../application/gateways/i-ai-chat.gateway.js';

/** A conversation belongs to one user; only that user reads it. */
export interface Conversation {
  id: UUID;
  userId: UUID;
  title: string;
  createdAt: Date;
  /** Date of the last exchange; renaming or pinning does not change it. */
  updatedAt: Date;
  /** Pinned conversations come first in the list, the last pinned first. */
  pinnedAt: Date | null;
}

/**
 * One turn of a conversation, kept as generated (cahier des charges §4.3):
 * the answer, its date, the model, the useful parameters, the retrieved passages
 * and the authorization context (spaces readable at generation time, §4.7).
 */
export interface ConversationMessage {
  id: UUID;
  conversationId: UUID;
  role: 'user' | 'model';
  content: string;
  createdAt: Date;
  model: string | null;
  params: Record<string, unknown>;
  allowedEspaceIds: UUID[];
  references: AiChatReference[];
  saved: boolean;
  reportedAt: Date | null;
  reportReason: string | null;
}

export type NewConversationMessage = Omit<
  ConversationMessage,
  'id' | 'createdAt' | 'saved' | 'reportedAt' | 'reportReason'
>;

/** An answer reported as incorrect, for the platform's follow-up (§4.2, §4.5). */
export interface ReportedAnswer {
  answer: ConversationMessage;
  question: string | null;
  userId: UUID;
  conversationTitle: string;
}
