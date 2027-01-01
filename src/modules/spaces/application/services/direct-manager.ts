import type { UUID } from 'node:crypto';
import type { SpaceMembership } from '../../domain/entities/space-membership.js';
import type { SpaceMembershipRepository } from '../../domain/repositories/i-space-membership.repository.js';
import type { SchoolMembershipGateway } from '../ports/school-membership.gateway.js';

/**
 * Direct manager of a space who still holds the role: a manager who can no longer
 * read the school (suspended, revoked, replaced administrator) keeps no right on
 * the space, so it must not block the nomination of a successor. Such a stale
 * manager is removed here, in the name of the actor, and null is returned.
 */
export async function currentDirectManager(
  memberships: SpaceMembershipRepository,
  schools: SchoolMembershipGateway,
  space: { id: UUID; schoolId: UUID },
  actorId: UUID,
): Promise<SpaceMembership | null> {
  const manager = await memberships.findDirectManager(space.id);
  if (!manager) return null;
  if ((await schools.readableSchoolIds(manager.userId as UUID)).has(space.schoolId)) return manager;
  manager.remove(actorId);
  await memberships.save(manager);
  return null;
}
