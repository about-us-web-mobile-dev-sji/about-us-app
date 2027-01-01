import { Logger, Module } from '@nestjs/common';
import { VIRUS_SCANNER, type VirusScannerGateway } from './application/gateways/i-virus-scanner.gateway.js';
import { ClamdVirusScanner } from './infrastructure/antivirus/clamd-virus-scanner.js';
import { APP_FILTER } from '@nestjs/core';
import { TypeOrmModule, getRepositoryToken } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { DatabaseModule } from '../../shared/infrastructure/database/database.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { SpacesModule } from '../spaces/spaces.module.js';
import { ReadableSpacesResolver } from '../spaces/application/services/readable-spaces.resolver.js';
import {
  SPACE_AUTHORIZATION_GATEWAY,
  type SpaceAuthorizationGateway,
} from '../spaces/application/ports/space-authorization.gateway.js';
import {
  SPACE_ACCESS,
  type SpaceAccessGateway,
} from './application/gateways/i-space-access.gateway.js';
import { MediaAccessPolicy } from './application/services/media-access.policy.js';
import { SpacesAccessGateway } from './infrastructure/spaces/spaces-access.gateway.js';
import {
  AI_INDEXER,
  type AiIndexerGateway,
} from './application/gateways/i-ai-indexer.gateway.js';
import {
  OBJECT_STORAGE,
  type ObjectStorageGateway,
} from './application/gateways/i-object-storage.gateway.js';
import { MediaPersistenceService } from './application/services/media-persistence.service.js';
import { ResourceIndexNotifier } from './application/services/resource-index-notifier.js';
import { ConfirmUpload } from './application/use-cases/commands/confirm-upload/confirm-upload.js';
import { DeleteMedia } from './application/use-cases/commands/delete-media/delete-media.js';
import { ImportFromUrl } from './application/use-cases/commands/import-from-url/import-from-url.js';
import { PublicUrlFetchPolicy } from './infrastructure/network/public-url-fetch-policy.js';
import { ImportLocal } from './application/use-cases/commands/import-local/import-local.js';
import { RegisterInternalResource } from './application/use-cases/commands/register-internal-resource/register-internal-resource.js';
import { RequestPresignedUrl } from './application/use-cases/commands/request-presigned-url/request-presigned-url.js';
import { ReplaceMedia } from './application/use-cases/commands/replace-media/replace-media.js';
import { ListMediaVersions } from './application/use-cases/queries/list-media-versions/list-media-versions.js';
import {
  MEDIA_VERSION_REPOSITORY,
  type MediaVersionRepository,
} from './domain/repositories/i-media-version.repository.js';
import { MediaVersionOrmEntity } from './infrastructure/persistence/typeorm/media-version.entity.js';
import { TypeormMediaVersionRepository } from './infrastructure/persistence/typeorm-media-version.repository.js';
import { ListRessources } from './application/use-cases/queries/list-ressources/list-ressources.js';
import {
  MEDIA_REPOSITORY,
  type MediaRepository,
} from './domain/repositories/i-media.repository.js';
import {
  PENDING_UPLOAD_REPOSITORY,
  type PendingUploadRepository,
} from './domain/repositories/i-pending-upload.repository.js';
import {
  AI_SERVICE_CONFIG,
  aiServiceConfig,
  type AiServiceConfig,
} from './infrastructure/ai-service.config.js';
import { HttpAiIndexer } from './infrastructure/http/http-ai-indexer.js';
import { InternalResourceController } from './infrastructure/http/internal-resource.controller.js';
import { MediathequeExceptionFilter } from './infrastructure/http/mediatheque-exception.filter.js';
import { MediathequeController } from './infrastructure/http/mediatheque.controller.js';
import {
  MEDIATHEQUE_CONFIG,
  mediathequeConfig,
  type MediathequeConfig,
} from './infrastructure/mediatheque.config.js';
import { TypeormMediaRepository } from './infrastructure/persistence/typeorm-media.repository.js';
import { TypeormPendingUploadRepository } from './infrastructure/persistence/typeorm-pending-upload.repository.js';
import { MediaOrmEntity } from './infrastructure/persistence/typeorm/media.entity.js';
import { PendingUploadOrmEntity } from './infrastructure/persistence/typeorm/pending-upload.entity.js';
import { S3ObjectStorage } from './infrastructure/storage/s3-object-storage.js';

@Module({
  imports: [
    DatabaseModule,
    TypeOrmModule.forFeature([MediaOrmEntity, PendingUploadOrmEntity, MediaVersionOrmEntity]),
    AuthModule,
    SpacesModule,
  ],
  controllers: [MediathequeController, InternalResourceController],
  exports: [AI_SERVICE_CONFIG, MEDIA_REPOSITORY],
  providers: [
    {
      // Antivirus (§5.2) : actif dès que CLAMAV_HOST est défini ; sinon aucun scan.
      provide: VIRUS_SCANNER,
      useFactory: () => {
        const host = process.env.CLAMAV_HOST?.trim();
        if (!host) {
          new Logger('Mediatheque').warn('CLAMAV_HOST is not set: uploaded files are not scanned for viruses');
          return null;
        }
        return new ClamdVirusScanner(host, Number(process.env.CLAMAV_PORT ?? 3310));
      },
    },
    { provide: APP_FILTER, useClass: MediathequeExceptionFilter },
    { provide: MEDIATHEQUE_CONFIG, useFactory: () => mediathequeConfig() },
    {
      provide: MEDIA_VERSION_REPOSITORY,
      inject: [getRepositoryToken(MediaVersionOrmEntity)],
      useFactory: (repo: Repository<MediaVersionOrmEntity>) => new TypeormMediaVersionRepository(repo),
    },
    {
      provide: ReplaceMedia,
      inject: [MEDIA_REPOSITORY, MEDIA_VERSION_REPOSITORY, MediaPersistenceService, ResourceIndexNotifier],
      useFactory: (
        medias: MediaRepository,
        versions: MediaVersionRepository,
        persistence: MediaPersistenceService,
        notifier: ResourceIndexNotifier,
      ) => new ReplaceMedia(medias, versions, persistence, notifier),
    },
    {
      provide: ListMediaVersions,
      inject: [MEDIA_REPOSITORY, MEDIA_VERSION_REPOSITORY],
      useFactory: (medias: MediaRepository, versions: MediaVersionRepository) =>
        new ListMediaVersions(medias, versions),
    },
    {
      provide: SPACE_ACCESS,
      inject: [ReadableSpacesResolver, SPACE_AUTHORIZATION_GATEWAY],
      useFactory: (
        readable: ReadableSpacesResolver,
        authorization: SpaceAuthorizationGateway,
      ) => new SpacesAccessGateway(readable, authorization),
    },
    {
      provide: MediaAccessPolicy,
      inject: [SPACE_ACCESS, MEDIA_REPOSITORY, PENDING_UPLOAD_REPOSITORY],
      useFactory: (
        spaces: SpaceAccessGateway,
        medias: MediaRepository,
        pending: PendingUploadRepository,
      ) => new MediaAccessPolicy(spaces, medias, pending),
    },
    { provide: AI_SERVICE_CONFIG, useFactory: () => aiServiceConfig() },
    {
      provide: AI_INDEXER,
      inject: [AI_SERVICE_CONFIG],
      useFactory: (config: AiServiceConfig) => new HttpAiIndexer(config),
    },
    {
      provide: ResourceIndexNotifier,
      inject: [AI_INDEXER],
      useFactory: (aiIndexer: AiIndexerGateway) =>
        new ResourceIndexNotifier(aiIndexer),
    },
    {
      provide: OBJECT_STORAGE,
      inject: [MEDIATHEQUE_CONFIG],
      useFactory: (config: MediathequeConfig) => new S3ObjectStorage(config),
    },
    {
      provide: MEDIA_REPOSITORY,
      useFactory: (repo: Repository<MediaOrmEntity>) =>
        new TypeormMediaRepository(repo),
      inject: [getRepositoryToken(MediaOrmEntity)],
    },
    {
      provide: PENDING_UPLOAD_REPOSITORY,
      useFactory: (repo: Repository<PendingUploadOrmEntity>) =>
        new TypeormPendingUploadRepository(repo),
      inject: [getRepositoryToken(PendingUploadOrmEntity)],
    },
    {
      provide: MediaPersistenceService,
      inject: [
        OBJECT_STORAGE,
        MEDIA_REPOSITORY,
        MEDIATHEQUE_CONFIG,
        ResourceIndexNotifier,
        VIRUS_SCANNER,
      ],
      useFactory: (
        storage: ObjectStorageGateway,
        medias: MediaRepository,
        config: MediathequeConfig,
        notifier: ResourceIndexNotifier,
        scanner: VirusScannerGateway | null,
      ) => new MediaPersistenceService(storage, medias, config, notifier, scanner ?? undefined),
    },
    {
      provide: RequestPresignedUrl,
      inject: [OBJECT_STORAGE, PENDING_UPLOAD_REPOSITORY, MEDIATHEQUE_CONFIG],
      useFactory: (
        storage: ObjectStorageGateway,
        pending: PendingUploadRepository,
        config: MediathequeConfig,
      ) => new RequestPresignedUrl(storage, pending, config),
    },
    {
      provide: ConfirmUpload,
      inject: [
        OBJECT_STORAGE,
        PENDING_UPLOAD_REPOSITORY,
        MEDIA_REPOSITORY,
        ResourceIndexNotifier,
      ],
      useFactory: (
        storage: ObjectStorageGateway,
        pending: PendingUploadRepository,
        medias: MediaRepository,
        notifier: ResourceIndexNotifier,
      ) => new ConfirmUpload(storage, pending, medias, notifier),
    },
    {
      provide: DeleteMedia,
      inject: [AI_INDEXER, MEDIA_REPOSITORY],
      useFactory: (aiIndexer: AiIndexerGateway, medias: MediaRepository) =>
        new DeleteMedia(aiIndexer, medias),
    },
    {
      provide: ImportFromUrl,
      inject: [MediaPersistenceService],
      useFactory: (persistence: MediaPersistenceService) =>
        new ImportFromUrl(persistence, new PublicUrlFetchPolicy()),
    },
    {
      provide: ImportLocal,
      inject: [MediaPersistenceService],
      useFactory: (persistence: MediaPersistenceService) =>
        new ImportLocal(persistence),
    },
    {
      provide: ListRessources,
      inject: [MEDIA_REPOSITORY, AI_INDEXER],
      useFactory: (medias: MediaRepository, aiIndexer: AiIndexerGateway) =>
        new ListRessources(medias, aiIndexer),
    },
    {
      provide: RegisterInternalResource,
      inject: [MEDIA_REPOSITORY],
      useFactory: (medias: MediaRepository) =>
        new RegisterInternalResource(medias),
    },
  ],
})
export class MediathequeModule {}

