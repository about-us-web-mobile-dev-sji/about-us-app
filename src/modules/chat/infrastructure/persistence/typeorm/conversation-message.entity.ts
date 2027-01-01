import { Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';
import type { UUID } from 'node:crypto';
import type { AiChatReference } from '../../../application/gateways/i-ai-chat.gateway.js';

@Entity({ schema: 'chat', name: 'messages' })
@Index('idx_messages_conversation_created', ['conversationId', 'createdAt'])
export class ConversationMessageOrmEntity {
  @PrimaryColumn({ type: 'uuid' })
  id!: UUID;

  @Column({ type: 'uuid', name: 'conversation_id' })
  conversationId!: UUID;

  @Column({ type: 'varchar', length: 8 })
  role!: 'user' | 'model';

  @Column({ type: 'text' })
  content!: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;

  @Column({ type: 'varchar', length: 128, nullable: true })
  model!: string | null;

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  params!: Record<string, unknown>;

  @Column({ type: 'jsonb', name: 'allowed_espace_ids', default: () => "'[]'::jsonb" })
  allowedEspaceIds!: UUID[];

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  references!: AiChatReference[];

  @Column({ type: 'boolean', default: false })
  saved!: boolean;

  @Column({ type: 'timestamptz', name: 'reported_at', nullable: true })
  reportedAt!: Date | null;

  @Column({ type: 'text', name: 'report_reason', nullable: true })
  reportReason!: string | null;
}
