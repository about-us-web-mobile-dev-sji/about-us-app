import type { UUID } from 'node:crypto';
import type { Repository } from 'typeorm';
import type { MediaVersion } from '../../domain/entities/media-version.js';
import type { MediaVersionRepository } from '../../domain/repositories/i-media-version.repository.js';
import { MediaVersionOrmEntity } from './typeorm/media-version.entity.js';

export class TypeormMediaVersionRepository implements MediaVersionRepository {
  constructor(private readonly repo: Repository<MediaVersionOrmEntity>) {}

  async save(version: MediaVersion): Promise<MediaVersion> {
    const saved = await this.repo.save(
      this.repo.create({ ...version, taille: String(version.taille) }),
    );
    return toDomain(saved);
  }

  async listByMedia(mediaId: UUID): Promise<MediaVersion[]> {
    const entities = await this.repo.find({ where: { mediaId }, order: { replacedAt: 'DESC' } });
    return entities.map(toDomain);
  }
}

function toDomain(entity: MediaVersionOrmEntity): MediaVersion {
  return { ...entity, taille: Number(entity.taille) };
}
