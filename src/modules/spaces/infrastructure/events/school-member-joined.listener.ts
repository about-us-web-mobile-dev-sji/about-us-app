import { Inject, Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import type { UUID } from 'node:crypto';
import {
  SCHOOL_MEMBER_JOINED,
  type SchoolMemberJoinedEvent,
} from '../../../school/application/events/school-member-joined.event.js';
import { SpaceMembership } from '../../domain/entities/space-membership.js';
import { SpaceMembershipRole } from '../../domain/enums/space-membership-role.js';
import {
  SPACE_REPOSITORY,
  type SpaceRepository,
} from '../../domain/repositories/i-space.repository.js';
import {
  SPACE_MEMBERSHIP_REPOSITORY,
  type SpaceMembershipRepository,
} from '../../domain/repositories/i-space-membership.repository.js';

/**
 * Whoever enters a school (invitation accepted, sign-up with an allowed domain)
 * becomes a member of its root space, and so reads what is shared at the root.
 * An existing membership of the root, active or removed, is left as it is: a
 * removal by the administrator is not undone here.
 */
@Injectable()
export class SchoolMemberJoinedListener {
  private readonly logger = new Logger(SchoolMemberJoinedListener.name);

  constructor(
    @Inject(SPACE_REPOSITORY) private readonly spaces: SpaceRepository,
    @Inject(SPACE_MEMBERSHIP_REPOSITORY)
    private readonly memberships: SpaceMembershipRepository,
  ) {}

  @OnEvent(SCHOOL_MEMBER_JOINED)
  async handle(event: SchoolMemberJoinedEvent): Promise<void> {
    try {
      const root = await this.spaces.findSchoolRoot(event.schoolId as UUID);
      if (!root?.id) return;
      if (
        await this.memberships.findBySpaceAndUser(root.id, event.userId as UUID)
      )
        return;
      await this.memberships.save(
        SpaceMembership.create({
          spaceId: root.id,
          userId: event.userId as UUID,
          role: SpaceMembershipRole.MEMBER,
          grantedBy: event.grantedBy as UUID,
        }),
      );
    } catch (error) {
      // The person is in the school; the root can still be joined by hand.
      this.logger.error(
        `Member ${event.userId} not added to the root of ${event.schoolId}`,
        error as Error,
      );
    }
  }
}
