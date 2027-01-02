import type { UUID } from 'node:crypto';
import type { GlobalRole } from '../../../user/domain/enum/global-role.enum.js';

export const SPACE_ACCESS = Symbol('SPACE_ACCESS');

export interface MediaActor {
  id: UUID;
  globalRole: GlobalRole;
}

/** What the médiathèque needs to know from the Espace module. */
export interface SpaceAccessGateway {
  /** Spaces whose content the actor may read: its spaces and their ancestors. */
  readableSpaceIds(actor: MediaActor): Promise<UUID[]>;
  /** True when the actor manages the space, directly or through an ancestor. */
  canManageSpace(actor: MediaActor, spaceId: UUID): Promise<boolean>;
}
