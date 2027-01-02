import type { UUID } from 'node:crypto';

export const AI_CHAT = Symbol('AI_CHAT');

export interface AiChatMessage {
  role: 'user' | 'model';
  content: string;
}

export interface AiChatReference {
  resourceId: UUID;
  espaceId: UUID;
  version: number;
  page: number;
  text: string;
  boxes?: number[][];
  nom?: string;
}

export interface AiChatRequest {
  messages: AiChatMessage[];
  allowedEspaceIds: UUID[];
  espaceId?: UUID;
  resourceIds?: UUID[];
  noContext?: boolean;
  /** Ask for a short conversation title as well (one more model call). */
  generateTitle?: boolean;
}

export interface AiChatResponse {
  message: AiChatMessage;
  references?: AiChatReference[];
  /** Present when generateTitle was asked and the title could be generated. */
  title?: string | null;
  /** Model that generated the answer, when the AI service reports it. */
  model?: string;
}

export interface AiChatGateway {
  send(request: AiChatRequest): Promise<AiChatResponse>;
}
