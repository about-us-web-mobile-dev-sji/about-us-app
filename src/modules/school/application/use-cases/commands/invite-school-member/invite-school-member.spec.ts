import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InviteSchoolMemberUseCase } from './invite-school-member.js';
import { SchoolInvitation } from '../../../../domain/entities/school-invitation.entity.js';
import { InvitationStatus } from '../../../../domain/enums/invitation-status.enum.js';
import { MembershipStatus } from '../../../../domain/enums/membership-status.enum.js';
import { SchoolRole } from '../../../../domain/enums/school-role.enum.js';
import { SchoolStatus } from '../../../../domain/enums/school-status.enum.js';
import { InvalidSchoolException } from '../../../../domain/exceptions/invalid-school.exception.js';
import { InvalidSchoolMembershipException } from '../../../../domain/exceptions/invalid-school-membership.exception.js';
import { SchoolMembershipActionForbiddenException } from '../../../../domain/exceptions/school-membership-action-forbidden.exception.js';
import { SchoolNotFoundException } from '../../../../domain/exceptions/school-not-found.exception.js';
import type { SchoolInvitationRepository } from '../../../../domain/repositories/i-school-invitation.repository.js';
import type { UserAccountService } from '../../../../../user/application/user-account.service.js';
import { SCHOOL_ID, membershipOf, world } from '../../../testing/school-test-helpers.js';
import type { SchoolMembership } from '../../../../domain/entities/school-membership.entity.js';

describe('InviteSchoolMemberUseCase', () => {
  const emit = vi.fn();
  const setup = (
    members: SchoolMembership[],
    o: { blocked?: boolean; accounts?: Record<string, string>; schoolFound?: boolean; allowedDomains?: string[] } = {},
  ) => {
    const w = world(members, {
      schoolStatus: o.blocked ? SchoolStatus.BLOCKED : SchoolStatus.ACTIVE,
      allowedDomains: o.allowedDomains,
    });
    let invitations: SchoolInvitation[] = [];
    let nextId = 1;
    const invitationRepo: SchoolInvitationRepository = {
      findById: async () => null,
      findBySchoolPaginated: async () => ({ items: [], total: 0, page: 1, limit: 20, totalPages: 0 }),
      hasPendingForEmail: async () => false,
      findByTokenHash: async () => null,
      findPendingBySchoolAndEmail: async (sId, email) =>
        invitations.filter(
          (i) => i.schoolId === sId && i.email === email && i.status === InvitationStatus.PENDING,
        ),
      save: async (invitation) => {
        const saved = invitation.id
          ? invitation
          : SchoolInvitation.reconstitute({ ...invitation.toPrimitives(), id: `invitation-${nextId++}` });
        invitations = invitations.some((i) => i.id === saved.id)
          ? invitations.map((i) => (i.id === saved.id ? saved : i))
          : [...invitations, saved];
        return saved;
      },
    };
    const accounts = o.accounts ?? {};
    const users = {
      requiresPasswordAuthentication: async (id: string) => id === 'root-user',
      notificationRecipientByEmail: async (email: string) =>
        accounts[email] ? { id: accounts[email] } : null,
    } as unknown as UserAccountService;
    const schools = o.schoolFound === false ? { findById: async () => null } : w.schools;
    return {
      useCase: new InviteSchoolMemberUseCase(
        schools as never,
        invitationRepo,
        w.memberships.repo,
        users,
        { emit } as never,
        w.authorization,
      ),
      invitations: () => invitations,
    };
  };

  const base = { schoolId: SCHOOL_ID, email: 'new@ecole.test' };

  beforeEach(() => emit.mockClear());

  it('lets the administrator invite an external address, but not a space manager', async () => {
    const ctx = setup([membershipOf('admin', SchoolRole.ADMIN), membershipOf('u', SchoolRole.MEMBER)], { allowedDomains: ['lycee.cm'] });

    await expect(
      ctx.useCase.handle({ ...base, email: 'parent@gmail.com', performedBy: 'admin' }),
    ).resolves.toBeDefined();
    await expect(
      ctx.useCase.handle({ ...base, email: 'eleve@gmail.com', performedBy: 'u', spaceId: 'space-1', spaceManager: true }),
    ).rejects.toMatchObject({ code: 'SCHOOL_EMAIL_DOMAIN_NOT_ALLOWED' });
    await expect(
      ctx.useCase.handle({ ...base, email: 'eleve@lycee.cm', performedBy: 'u', spaceId: 'space-1', spaceManager: true }),
    ).resolves.toBeDefined();
  });

  it('lets the administrator invite, always as a member', async () => {
    const ctx = setup([membershipOf('admin', SchoolRole.ADMIN)]);
    const { invitation } = await ctx.useCase.handle({ ...base, performedBy: 'admin' });

    expect(invitation.role).toBe(SchoolRole.MEMBER);
    expect(invitation.status).toBe(InvitationStatus.PENDING);
    expect(emit).toHaveBeenCalledWith('invitation.sent', expect.objectContaining({ schoolId: SCHOOL_ID }));
    expect(JSON.stringify(invitation)).not.toMatch(/token/i);
  });

  it('lets the platform administrator invite without being a member', async () => {
    const ctx = setup([]);
    await expect(
      ctx.useCase.handle({ ...base, performedBy: 'root', platformAdmin: true }),
    ).resolves.toBeDefined();
  });

  it('lets a space manager (checked by the spaces module) invite for its space', async () => {
    const ctx = setup([membershipOf('u', SchoolRole.MEMBER)]);
    const { invitation } = await ctx.useCase.handle({
      ...base,
      performedBy: 'u',
      spaceId: 'space-1',
      spaceManager: true,
    });
    expect(invitation.spaceId).toBe('space-1');
    expect(invitation.role).toBe(SchoolRole.MEMBER);
    expect(ctx.invitations()[0].spaceId).toBe('space-1');
  });

  it('refuses a space manager invitation without a space', async () => {
    const ctx = setup([membershipOf('u', SchoolRole.MEMBER)]);
    await expect(
      ctx.useCase.handle({ ...base, performedBy: 'u', spaceManager: true }),
    ).rejects.toBeInstanceOf(InvalidSchoolMembershipException);
  });

  it('refuses a member', async () => {
    const ctx = setup([membershipOf('u', SchoolRole.MEMBER)]);
    await expect(ctx.useCase.handle({ ...base, performedBy: 'u' })).rejects.toBeInstanceOf(
      SchoolMembershipActionForbiddenException,
    );
  });

  it('refuses someone who is not a member of the school', async () => {
    const ctx = setup([]);
    await expect(ctx.useCase.handle({ ...base, performedBy: 'ghost' })).rejects.toBeInstanceOf(
      SchoolMembershipActionForbiddenException,
    );
  });

  it('refuses a suspended administrator', async () => {
    const ctx = setup([membershipOf('admin', SchoolRole.ADMIN, MembershipStatus.SUSPENDED)]);
    await expect(ctx.useCase.handle({ ...base, performedBy: 'admin' })).rejects.toBeInstanceOf(
      SchoolMembershipActionForbiddenException,
    );
  });

  it('refuses an invalid email', async () => {
    const ctx = setup([membershipOf('admin', SchoolRole.ADMIN)]);
    await expect(
      ctx.useCase.handle({ ...base, email: 'not-an-email', performedBy: 'admin' }),
    ).rejects.toBeInstanceOf(InvalidSchoolMembershipException);
  });

  it('refuses everybody when the school is blocked, and an unknown school', async () => {
    const blocked = setup([membershipOf('admin', SchoolRole.ADMIN)], { blocked: true });
    await expect(blocked.useCase.handle({ ...base, performedBy: 'admin' })).rejects.toBeInstanceOf(
      InvalidSchoolException,
    );
    const missing = setup([], { schoolFound: false });
    await expect(missing.useCase.handle({ ...base, performedBy: 'admin' })).rejects.toBeInstanceOf(
      SchoolNotFoundException,
    );
  });

  describe('people who already have a membership', () => {
    const accounts = { 'new@ecole.test': 'invitee' };

    it.each([
      ['active', MembershipStatus.ACTIVE],
      ['suspended', MembershipStatus.SUSPENDED],
      ['revoked', MembershipStatus.REVOKED],
    ])('refuses an %s member', async (_label, status) => {
      const ctx = setup([membershipOf('admin', SchoolRole.ADMIN), membershipOf('invitee', SchoolRole.MEMBER, status)], {
        accounts,
      });
      await expect(ctx.useCase.handle({ ...base, performedBy: 'admin' })).rejects.toThrow();
    });

    it('accepts an inactive member', async () => {
      const ctx = setup(
        [membershipOf('admin', SchoolRole.ADMIN), membershipOf('invitee', SchoolRole.MEMBER, MembershipStatus.INACTIVE)],
        { accounts },
      );
      await expect(ctx.useCase.handle({ ...base, performedBy: 'admin' })).resolves.toBeDefined();
    });
  });

  it('never invites the platform administrator', async () => {
    const ctx = setup([membershipOf('admin', SchoolRole.ADMIN)], { accounts: { 'new@ecole.test': 'root-user' } });
    await expect(ctx.useCase.handle({ ...base, performedBy: 'admin' })).rejects.toBeInstanceOf(
      SchoolMembershipActionForbiddenException,
    );
  });

  it('keeps pending invitations for other spaces when a manager invites again', async () => {
    const ctx = setup([membershipOf('admin', SchoolRole.ADMIN), membershipOf('u', SchoolRole.MEMBER)]);
    await ctx.useCase.handle({ ...base, performedBy: 'u', spaceId: 'space-1', spaceManager: true });
    await ctx.useCase.handle({ ...base, performedBy: 'u', spaceId: 'space-2', spaceManager: true });
    await ctx.useCase.handle({ ...base, performedBy: 'u', spaceId: 'space-2', spaceManager: true });
    expect(ctx.invitations().map((i) => [i.spaceId, i.status])).toEqual([
      ['space-1', InvitationStatus.PENDING],
      ['space-2', InvitationStatus.CANCELLED],
      ['space-2', InvitationStatus.PENDING],
    ]);
  });

  it('cancels earlier pending invitations when inviting the same address again', async () => {
    const ctx = setup([membershipOf('admin', SchoolRole.ADMIN)]);
    await ctx.useCase.handle({ ...base, performedBy: 'admin' });
    await ctx.useCase.handle({ ...base, performedBy: 'admin' });
    const statuses = ctx.invitations().map((i) => i.status);
    expect(statuses).toEqual([InvitationStatus.CANCELLED, InvitationStatus.PENDING]);
  });
});
