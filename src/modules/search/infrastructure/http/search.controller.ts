import { RateLimit } from '../../../../shared/infrastructure/http/rate-limit.js';
import { Controller, Get, Query, Req, UsePipes, ValidationPipe } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';
import type { UUID } from 'node:crypto';
import type { AuthenticatedRequest } from '../../../auth/infrastructure/api/guard/auth.guard.js';
import { MediaCategorie } from '../../../mediatheque/domain/enums/media-categorie.enum.js';
import { SearchCorpus } from '../../application/use-cases/queries/search-corpus/search-corpus.js';

export class SearchQueryDto {
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  q!: string;

  @IsOptional()
  @IsUUID()
  espaceId?: UUID;

  @IsOptional()
  @IsIn(Object.values(MediaCategorie))
  categorie?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  limit?: number;
}

/** Authenticated by the global AuthGuard. */
@Controller('search')
@UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
export class SearchController {
  constructor(private readonly searchCorpus: SearchCorpus) {}

  @RateLimit({ limit: 60, windowMs: 60_000 })
  @Get()
  search(@Req() req: AuthenticatedRequest, @Query() query: SearchQueryDto) {
    return this.searchCorpus.handle(
      { id: req.auth.user.id as UUID, globalRole: req.auth.user.globalRole },
      { query: query.q, espaceId: query.espaceId, categorie: query.categorie, limit: query.limit },
    );
  }
}
