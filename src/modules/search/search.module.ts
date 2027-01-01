import { Module } from '@nestjs/common';
import { MediathequeModule } from '../mediatheque/mediatheque.module.js';
import {
  AI_SERVICE_CONFIG,
  type AiServiceConfig,
} from '../mediatheque/infrastructure/ai-service.config.js';
import {
  MEDIA_REPOSITORY,
  type MediaRepository,
} from '../mediatheque/domain/repositories/i-media.repository.js';
import { SpacesModule } from '../spaces/spaces.module.js';
import { ReadableSpacesResolver } from '../spaces/application/services/readable-spaces.resolver.js';
import {
  PASSAGE_SEARCH,
  type PassageSearchGateway,
} from './application/gateways/i-passage-search.gateway.js';
import { SearchCorpus } from './application/use-cases/queries/search-corpus/search-corpus.js';
import { HttpPassageSearch } from './infrastructure/http/http-passage-search.js';
import { SearchController } from './infrastructure/http/search.controller.js';

@Module({
  imports: [SpacesModule, MediathequeModule],
  controllers: [SearchController],
  providers: [
    {
      provide: PASSAGE_SEARCH,
      inject: [AI_SERVICE_CONFIG],
      useFactory: (config: AiServiceConfig) => new HttpPassageSearch(config),
    },
    {
      provide: SearchCorpus,
      inject: [ReadableSpacesResolver, MEDIA_REPOSITORY, PASSAGE_SEARCH],
      useFactory: (
        scope: ReadableSpacesResolver,
        medias: MediaRepository,
        passages: PassageSearchGateway,
      ) => new SearchCorpus(scope, medias, passages),
    },
  ],
})
export class SearchModule {}
