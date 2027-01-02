import type { UUID } from 'node:crypto';
import { GlobalRole } from '../../../user/domain/enum/global-role.enum.js';
import { Ressource } from '../../domain/entities/ressource.entity.js';
import { MediaAccessForbiddenException } from '../../domain/exceptions/media-access-forbidden.exception.js';
import { MediaNotFoundException } from '../../domain/exceptions/media-not-found.exception.js';
import type { MediaRepository } from '../../domain/repositories/i-media.repository.js';
import type { PendingUploadRepository } from '../../domain/repositories/i-pending-upload.repository.js';
import type { MediaActor, SpaceAccessGateway } from '../gateways/i-space-access.gateway.js';

/**
 * Who may do what in the médiathèque:
 * - read the resources of a space: its members and the members of its descendants
 *   (a user reads its spaces and all their ancestors), and the SUPER_ADMIN;
 * - add or delete a resource: whoever manages the space (direct or inherited
 *   manager) and the SUPER_ADMIN;
 * - media outside any space: SUPER_ADMIN only.
 */
export class MediaAccessPolicy {
  constructor(
    private readonly spaces: SpaceAccessGateway,
    private readonly medias: MediaRepository,
    private readonly pending: PendingUploadRepository,
  ) {}

  async assertCanRead(actor: MediaActor, espaceId: UUID): Promise<void> {
    if (isSuperAdmin(actor)) return;
    const readable = await this.spaces.readableSpaceIds(actor);
    if (!readable.includes(espaceId)) throw new MediaAccessForbiddenException();
  }

  /** Spaces whose resources the actor may read (every active space for the SUPER_ADMIN). */
  readableEspaceIds(actor: MediaActor): Promise<UUID[]> {
    return this.spaces.readableSpaceIds(actor);
  }

  async assertCanWrite(actor: MediaActor, espaceId: UUID | null | undefined): Promise<void> {
    if (isSuperAdmin(actor)) return;
    if (!espaceId || !(await this.spaces.canManageSpace(actor, espaceId))) {
      throw new MediaAccessForbiddenException();
    }
  }

  async assertCanConfirm(actor: MediaActor, key: string): Promise<void> {
    if (isSuperAdmin(actor)) return;
    const existing = await this.medias.findByStorageKey(key);
    const espaceId =
      existing instanceof Ressource
        ? existing.espaceId
        : (await this.pending.findByKey(key))?.espaceId;
    await this.assertCanWrite(actor, espaceId);
  }

  /** Reading a document's versions needs read access to its space. */
  async assertCanReadMedia(actor: MediaActor, mediaId: UUID): Promise<void> {
    const media = await this.medias.findById(mediaId);
    if (!media) throw new MediaNotFoundException();
    if (isSuperAdmin(actor)) return;
    if (!(media instanceof Ressource)) throw new MediaAccessForbiddenException();
    await this.assertCanRead(actor, media.espaceId);
  }

  async assertCanDelete(actor: MediaActor, mediaId: UUID): Promise<void> {
    const media = await this.medias.findById(mediaId);
    if (!media) throw new MediaNotFoundException();
    await this.assertCanWrite(actor, media instanceof Ressource ? media.espaceId : null);
  }
}

function isSuperAdmin(actor: MediaActor): boolean {
  return actor.globalRole === GlobalRole.SUPER_ADMIN;
}
