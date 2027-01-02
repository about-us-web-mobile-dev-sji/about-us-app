import { Column, Entity, Index, PrimaryColumn } from 'typeorm';
import type { UUID } from 'node:crypto';
import { MediaCategorie } from '../../../domain/enums/media-categorie.enum.js';

@Entity({ schema: 'mediatheque', name: 'media_versions' })
@Index('idx_media_versions_media', ['mediaId', 'replacedAt'])
export class MediaVersionOrmEntity {
  @PrimaryColumn({ type: 'uuid' })
  id!: UUID;

  @Column({ type: 'uuid', name: 'media_id' })
  mediaId!: UUID;

  @Column({ type: 'varchar', length: 64 })
  version!: string;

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

  @Column({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;

  @Column({ type: 'timestamptz', name: 'replaced_at' })
  replacedAt!: Date;

  @Column({ type: 'uuid', name: 'replaced_by', nullable: true })
  replacedBy!: UUID | null;
}
