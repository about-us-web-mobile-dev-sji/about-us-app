import type { UUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { School } from '../../../../domain/entities/school.entity.js';
import { SchoolRole } from '../../../../domain/enums/school-role.enum.js';
import { SchoolStatus } from '../../../../domain/enums/school-status.enum.js';
import { MembershipStatus } from '../../../../domain/enums/membership-status.enum.js';
import { SchoolMembership } from '../../../../domain/entities/school-membership.entity.js';
import type { SchoolRepository } from '../../../../domain/repositories/i-school.repository.js';
import { inMemoryMemberships } from '../../../testing/school-test-helpers.js';
import { JoinSchoolsByDomainUseCase } from './join-schools-by-domain.js';

const school = (id: string, domains: string[], status = SchoolStatus.ACTIVE) =>
  School.reconstitute({
    id: id as UUID,
    name: id,
    phoneNumber: null,
    email: null,
    website: null,
    logo: null,
    status,
    allowedDomains: domains,
    createdAt: new Date(),
    updatedAt: new Date(),
    createdBy: 'root',
  });

const setup = (schools: School[], members: SchoolMembership[] = []) => {
  const store = inMemoryMemberships(members);
  const emit = vi.fn();
  const repo = { findAll: async () => schools } as unknown as SchoolRepository;
  return {
    useCase: new JoinSchoolsByDomainUseCase(repo, store.repo, {
      emit,
    } as never),
    store,
    emit,
  };
};

describe('JoinSchoolsByDomainUseCase', () => {
  it('makes a new account a member of the active schools that admit its domain', async () => {
    const ctx = setup([
      school('lycee', ['lycee.cm']),
      school('other', ['autre.cm']),
      school('open', []),
      school('blocked', ['lycee.cm'], SchoolStatus.BLOCKED),
    ]);
    const joined = await ctx.useCase.handle({
      userId: 'u1',
      email: 'Eleve@Lycee.cm',
    });

    expect(joined).toEqual(['lycee']);
    const [membership] = ctx.store.all();
    expect(membership.role).toBe(SchoolRole.MEMBER);
    expect(membership.status).toBe(MembershipStatus.ACTIVE);
    expect(ctx.emit).toHaveBeenCalledWith(
      'school.member.joined',
      expect.objectContaining({ schoolId: 'lycee', userId: 'u1' }),
    );
  });

  it('leaves an existing membership alone, even a revoked one', async () => {
    const revoked = SchoolMembership.reconstitute({
      id: 'm1',
      schoolId: 'lycee',
      userId: 'u1',
      role: SchoolRole.MEMBER,
      status: MembershipStatus.REVOKED,
      grantedBy: 'root',
      grantedAt: new Date(),
      revokedAt: new Date(),
      revokedBy: 'root',
    });
    const ctx = setup([school('lycee', ['lycee.cm'])], [revoked]);
    expect(
      await ctx.useCase.handle({ userId: 'u1', email: 'eleve@lycee.cm' }),
    ).toEqual([]);
    expect(ctx.store.all()).toHaveLength(1);
    expect(ctx.emit).not.toHaveBeenCalled();
  });

  it('tells whether an address may sign up alone', async () => {
    const ctx = setup([school('lycee', ['lycee.cm']), school('open', [])]);
    expect(await ctx.useCase.schoolsAdmitting('eleve@lycee.cm')).toHaveLength(
      1,
    );
    expect(await ctx.useCase.schoolsAdmitting('eleve@gmail.com')).toHaveLength(
      0,
    );
  });
});
