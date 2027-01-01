import { describe, expect, it } from 'vitest';
import { MembershipStatus } from '../../domain/enums/membership-status.enum.js';
import { SchoolRole } from '../../domain/enums/school-role.enum.js';
import { SchoolStatus } from '../../domain/enums/school-status.enum.js';
import type { SchoolRepository } from '../../domain/repositories/i-school.repository.js';
import { SCHOOL_ID, inMemoryMemberships, membershipOf } from '../testing/school-test-helpers.js';
import { SchoolAccessService } from './school-access.service.js';

const schoolsWith = (status: SchoolStatus) =>
  ({
    findByIds: async (ids: string[]) => ids.map((id) => ({ id, status, acceptsEmail: () => true })),
  }) as unknown as SchoolRepository;

describe('SchoolAccessService', () => {
  it('lists the schools of an active member', async () => {
    const { repo } = inMemoryMemberships([membershipOf('u-1')]);
    const service = new SchoolAccessService(repo, schoolsWith(SchoolStatus.ACTIVE));

    expect(await service.readableSchoolIds('u-1')).toEqual(new Set([SCHOOL_ID]));
    expect(await service.isActiveMember('u-1', SCHOOL_ID)).toBe(true);
  });

  it('keeps a BLOCKED school readable (read-only)', async () => {
    const { repo } = inMemoryMemberships([membershipOf('u-1')]);
    const service = new SchoolAccessService(repo, schoolsWith(SchoolStatus.BLOCKED));

    expect(await service.readableSchoolIds('u-1')).toEqual(new Set([SCHOOL_ID]));
  });

  it('gives nothing for a disabled school', async () => {
    const { repo } = inMemoryMemberships([membershipOf('u-1')]);
    const service = new SchoolAccessService(repo, schoolsWith(SchoolStatus.INACTIVE));

    expect(await service.readableSchoolIds('u-1')).toEqual(new Set());
  });

  it.each([MembershipStatus.SUSPENDED, MembershipStatus.REVOKED])(
    'gives nothing to a %s member',
    async (status) => {
      const { repo } = inMemoryMemberships([membershipOf('u-1', SchoolRole.MEMBER, status)]);
      const service = new SchoolAccessService(repo, schoolsWith(SchoolStatus.ACTIVE));

      expect(await service.readableSchoolIds('u-1')).toEqual(new Set());
      expect(await service.isActiveMember('u-1', SCHOOL_ID)).toBe(false);
    },
  );
});
