import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  PrimaryColumn,
} from 'typeorm';
import type { UUID } from 'node:crypto';
import { MediaCategorie } from '../../../domain/enums/media-categorie.enum.js';

@Entity({ schema: 'mediatheque', name: 'medias' })
@Index(['storageKey'], { unique: true })
@Index('idx_medias_espace_sha256', ['espaceId', 'sha256'])
export class MediaOrmEntity {
  @PrimaryColumn({ type: 'uuid' })
  id!: UUID;

  @Column({ type: 'varchar', length: 255 })
  nom!: string;

  @Column({ type: 'text' })
  url!: string;

  @Column({ type: 'bigint' })
  taille!: string;

  @Column({ type: 'varchar', length: 255, name: 'type_fichier' })
  typeFichier!: string;

  @Column({ type: 'varchar', length: 32 })
  categorie!: MediaCategorie;

  @Column({ type: 'varchar', length: 512, name: 'storage_key' })
  storageKey!: string;

  @Column({ type: 'varchar', length: 64, default: '1' })
  version!: string;

  @Column({ type: 'varchar', length: 64, nullable: true })
  sha256!: string | null;

  @Column({ type: 'uuid', nullable: true, name: 'espace_id' })
  espaceId!: UUID | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;

  /** Logical deletion: TypeORM leaves these rows out of every find. */
  @DeleteDateColumn({ type: 'timestamptz', name: 'deleted_at', nullable: true })
  deletedAt!: Date | null;
}
