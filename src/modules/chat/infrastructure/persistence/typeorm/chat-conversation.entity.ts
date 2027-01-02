import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { UUID } from 'node:crypto';

@Entity({ name: 'conversations', schema: 'chat' })
@Index('IDX_chat_conversations_user_updated', ['userId', 'updatedAt'])
export class ChatConversationEntity {
  @PrimaryColumn('uuid')
  id!: UUID;

  @Column({ type: 'text', name: 'user_id' })
  userId!: string;

  @Column({ type: 'varchar', length: 120 })
  title!: string;

  @Column({ type: 'integer', name: 'message_count', default: 0 })
  messageCount!: number;

  @Column({ type: 'timestamptz', name: 'pinned_at', nullable: true })
  pinnedAt!: Date | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt!: Date;
}
