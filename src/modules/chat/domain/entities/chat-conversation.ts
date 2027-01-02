import type { UUID } from 'node:crypto';

export type ChatConversationRole = 'user' | 'model';

export interface ChatConversationSource {
  resourceId: UUID;
  espaceId: UUID;
  version: number;
  page: number;
  text: string;
  boxes?: number[][];
  nom?: string;
}

export interface ChatConversationMessage {
  id: UUID;
  role: ChatConversationRole;
  content: string;
  createdAt: Date;
  resourceId?: UUID;
  resourceName?: string;
  sources?: ChatConversationSource[];
}

export interface ChatConversationTurn {
  question: string;
  answer: string;
  resourceId?: UUID;
  resourceName?: string;
  sources?: ChatConversationSource[];
  questionCreatedAt?: Date;
  answerCreatedAt?: Date;
}

export interface ChatConversation {
  id: UUID;
  title: string;
  createdAt: Date;
  updatedAt: Date;
  pinnedAt: Date | null;
  messages: ChatConversationMessage[];
}

export interface ChatConversationSummary {
  id: UUID;
  title: string;
  updatedAt: Date;
  pinnedAt: Date | null;
}
