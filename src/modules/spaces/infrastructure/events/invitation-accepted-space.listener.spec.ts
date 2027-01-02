import { describe, expect, it, vi } from 'vitest';
import { InvitationAcceptedEvent } from '../../../school/application/events/invitation-accepted.event.js';
import type { AddMemberUseCase } from '../../application/use-cases/commands/add-member/add-member.js';
import { SpaceMembershipRole } from '../../domain/enums/space-membership-role.js';
import { InvitationAcceptedSpaceListener } from './invitation-accepted-space.listener.js';

const event = (spaceId?: string) =>
  new InvitationAcceptedEvent(
    'manager',
    'school',
    'École',
    'invitee',
    new Date(),
    spaceId,
  );

describe('InvitationAcceptedSpaceListener', () => {
  it('adds the invitee to the space of a space manager invitation, in the manager’s name', async () => {
    const addMember = {
      handle: vi.fn(async () => ({})),
    } as unknown as AddMemberUseCase;
    await new InvitationAcceptedSpaceListener(addMember).handle(
      event('space-1'),
    );
    expect(addMember.handle).toHaveBeenCalledWith({
      spaceId: 'space-1',
      userId: 'invitee',
      role: SpaceMembershipRole.MEMBER,
      actorId: 'manager',
    });
  });

  it('does nothing for a school invitation without a space', async () => {
    const addMember = { handle: vi.fn() } as unknown as AddMemberUseCase;
    await new InvitationAcceptedSpaceListener(addMember).handle(event());
    expect(addMember.handle).not.toHaveBeenCalled();
  });

  it('never makes the acceptance fail when the space cannot be joined', async () => {
    const addMember = {
      handle: vi.fn(async () => {
        throw new Error('forbidden');
      }),
    } as unknown as AddMemberUseCase;
    await expect(
      new InvitationAcceptedSpaceListener(addMember).handle(event('space-1')),
    ).resolves.toBeUndefined();
  });
});
