import { Column, CreateDateColumn, Entity, Index, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import type { UUID } from 'node:crypto';

@Entity({ schema: 'chat', name: 'conversations' })
@Index('idx_conversations_user_updated', ['userId', 'updatedAt'])
export class ConversationOrmEntity {
  @PrimaryColumn({ type: 'uuid' })
  id!: UUID;

  @Column({ type: 'uuid', name: 'user_id' })
  userId!: UUID;

  @Column({ type: 'varchar', length: 255 })
  title!: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt!: Date;
}
