import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
} from 'typeorm';
import type { UUID } from 'node:crypto';
import type {
  ChatConversationRole,
  ChatConversationSource,
} from '../../../domain/entities/chat-conversation.js';

@Entity({ name: 'messages', schema: 'chat' })
@Index('UQ_chat_messages_conversation_sequence', ['conversationId', 'sequence'], {
  unique: true,
})
export class ChatMessageEntity {
  @PrimaryColumn('uuid')
  id!: UUID;

  @Column({ type: 'uuid', name: 'conversation_id' })
  conversationId!: UUID;

  @Column({ type: 'integer' })
  sequence!: number;

  @Column({ type: 'varchar', length: 8 })
  role!: ChatConversationRole;

  @Column({ type: 'text' })
  content!: string;

  @Column({ type: 'uuid', nullable: true, name: 'resource_id' })
  resourceId!: UUID | null;

  @Column({ type: 'varchar', length: 512, nullable: true, name: 'resource_name' })
  resourceName!: string | null;

  @Column({ type: 'simple-json', nullable: true })
  sources!: ChatConversationSource[] | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;
}
