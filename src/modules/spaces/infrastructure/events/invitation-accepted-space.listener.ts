import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import type { UUID } from 'node:crypto';
import type { InvitationAcceptedEvent } from '../../../school/application/events/invitation-accepted.event.js';
import { AddMemberUseCase } from '../../application/use-cases/commands/add-member/add-member.js';
import { SpaceMembershipRole } from '../../domain/enums/space-membership-role.js';
import { SpaceMemberAlreadyExistsException } from '../../domain/exceptions/space.exceptions.js';

/**
 * An invitation sent by a space manager also opens that space: once the invitee
 * has joined the school, it is added to the space as a member, in the name of
 * the manager who invited it.
 */
@Injectable()
export class InvitationAcceptedSpaceListener {
  private readonly logger = new Logger(InvitationAcceptedSpaceListener.name);

  constructor(private readonly addMember: AddMemberUseCase) {}

  @OnEvent('invitation.accepted')
  async handle(event: InvitationAcceptedEvent): Promise<void> {
    if (!event.spaceId) return;
    try {
      await this.addMember.handle({
        spaceId: event.spaceId as UUID,
        userId: event.adminUserId as UUID,
        role: SpaceMembershipRole.MEMBER,
        actorId: event.inviterId as UUID,
      });
    } catch (error) {
      if (error instanceof SpaceMemberAlreadyExistsException) return;
      // The invitee is in the school; the manager can still add it to the space by hand.
      this.logger.error(
        `Invitee ${event.adminUserId} not added to space ${event.spaceId}`,
        error as Error,
      );
    }
  }
}
