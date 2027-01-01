import type { UUID } from 'node:crypto';
import type { SpaceAuthorizationGateway } from '../../../spaces/application/ports/space-authorization.gateway.js';
import type { ReadableSpacesResolver } from '../../../spaces/application/services/readable-spaces.resolver.js';
import type {
  MediaActor,
  SpaceAccessGateway,
} from '../../application/gateways/i-space-access.gateway.js';

/** Adapter over the Espace module's public services. */
export class SpacesAccessGateway implements SpaceAccessGateway {
  constructor(
    private readonly readable: ReadableSpacesResolver,
    private readonly authorization: SpaceAuthorizationGateway,
  ) {}

  readableSpaceIds(actor: MediaActor): Promise<UUID[]> {
    return this.readable.resolve(actor.id, actor.globalRole);
  }

  canManageSpace(actor: MediaActor, spaceId: UUID): Promise<boolean> {
    return this.authorization.canManageSpace(actor.id, spaceId);
  }
}
