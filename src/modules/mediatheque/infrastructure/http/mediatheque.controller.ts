import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { UUID } from 'node:crypto';
import {
  AuthGuard,
  type AuthenticatedRequest,
} from '../../../auth/infrastructure/api/guard/auth.guard.js';
import { verifyWebOrigin } from '../../../auth/infrastructure/api/auth-transport.js';
import { ConfirmUpload } from '../../application/use-cases/commands/confirm-upload/confirm-upload.js';
import { DeleteMedia } from '../../application/use-cases/commands/delete-media/delete-media.js';
import { ImportFromUrl } from '../../application/use-cases/commands/import-from-url/import-from-url.js';
import { ImportLocal } from '../../application/use-cases/commands/import-local/import-local.js';
import { RequestPresignedUrl } from '../../application/use-cases/commands/request-presigned-url/request-presigned-url.js';
import { MediaAccessPolicy } from '../../application/services/media-access.policy.js';
import type { MediaActor } from '../../application/gateways/i-space-access.gateway.js';
import { ReplaceMedia } from '../../application/use-cases/commands/replace-media/replace-media.js';
import { ListMediaVersions } from '../../application/use-cases/queries/list-media-versions/list-media-versions.js';
import { ReplaceMediaDto } from './dto/replace-media.dto.js';
import { ListRessources } from '../../application/use-cases/queries/list-ressources/list-ressources.js';
import { ConfirmUploadDto } from './dto/confirm-upload.dto.js';
import { ImportFromUrlDto } from './dto/import-from-url.dto.js';
import { ImportLocalDto } from './dto/import-local.dto.js';
import { ListRessourcesDto } from './dto/list-ressources.dto.js';
import { RequestPresignedUrlDto } from './dto/request-presigned-url.dto.js';

@Controller('mediatheque')
@UseGuards(AuthGuard)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class MediathequeController {
  constructor(
    private readonly requestPresignedUrl: RequestPresignedUrl,
    private readonly confirmUpload: ConfirmUpload,
    private readonly importFromUrl: ImportFromUrl,
    private readonly importLocal: ImportLocal,
    private readonly deleteMedia: DeleteMedia,
    private readonly listRessources: ListRessources,
    private readonly config: ConfigService,
    private readonly access: MediaAccessPolicy,
    private readonly replaceMedia: ReplaceMedia,
    private readonly listVersions: ListMediaVersions,
  ) {}

  private actor(req: AuthenticatedRequest): MediaActor {
    return { id: req.auth.user.id as UUID, globalRole: req.auth.user.globalRole };
  }

  private mutation(req: AuthenticatedRequest) {
    if (req.cookies?.access_token) {
      verifyWebOrigin(req, this.config.getOrThrow<string>('auth.webOrigin'));
    }
  }

  @Get()
  async list(@Req() req: AuthenticatedRequest, @Query() query: ListRessourcesDto) {
    const actor = this.actor(req);
    let espaceIds: UUID[];
    if (query.espaceId) {
      await this.access.assertCanRead(actor, query.espaceId);
      espaceIds = [query.espaceId];
    } else {
      // Sans espace : tous ceux que l'utilisateur peut lire, comme le chat et la recherche.
      espaceIds = await this.access.readableEspaceIds(actor);
    }
    return this.listRessources.handle({ espaceIds, search: query.search });
  }

  @Post('presign')
  async requestUploadUrl(
    @Req() req: AuthenticatedRequest,
    @Body() body: RequestPresignedUrlDto,
  ) {
    this.mutation(req);
    await this.access.assertCanWrite(this.actor(req), body.espaceId);
    return this.requestPresignedUrl.handle(body);
  }

  @Post('confirm')
  async confirm(@Req() req: AuthenticatedRequest, @Body() body: ConfirmUploadDto) {
    this.mutation(req);
    await this.access.assertCanConfirm(this.actor(req), body.key);
    return this.confirmUpload.handle(body);
  }

  @Post('import-url')
  async importUrl(@Req() req: AuthenticatedRequest, @Body() body: ImportFromUrlDto) {
    this.mutation(req);
    await this.access.assertCanWrite(this.actor(req), body.espaceId);
    return this.importFromUrl.handle(body);
  }

  @Post('import-local')
  async importLocalFile(
    @Req() req: AuthenticatedRequest,
    @Body() body: ImportLocalDto,
  ) {
    this.mutation(req);
    await this.access.assertCanWrite(this.actor(req), body.espaceId);
    return this.importLocal.handle(body);
  }

  /** Uploads a new version of a document; the previous one is kept in its history. */
  @Post(':id/replace')
  async replace(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: UUID,
    @Body() body: ReplaceMediaDto,
  ) {
    this.mutation(req);
    const actor = this.actor(req);
    await this.access.assertCanDelete(actor, id);
    return this.replaceMedia.handle({ ...body, id, actorId: actor.id });
  }

  @Get(':id/versions')
  async versions(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: UUID,
  ) {
    await this.access.assertCanReadMedia(this.actor(req), id);
    return this.listVersions.handle(id);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: UUID,
  ) {
    this.mutation(req);
    await this.access.assertCanDelete(this.actor(req), id);
    await this.deleteMedia.handle({ id });
  }
}
