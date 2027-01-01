import type { UUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { School } from '../../../../domain/entities/school.entity.js';
import { SchoolStatus } from '../../../../domain/enums/school-status.enum.js';
import { InvalidSchoolException } from '../../../../domain/exceptions/invalid-school.exception.js';
import { SchoolNameAlreadyExistsException } from '../../../../domain/exceptions/school-name-already-exists.exception.js';
import { SchoolNotFoundException } from '../../../../domain/exceptions/school-not-found.exception.js';
import type { SchoolRepository } from '../../../../domain/repositories/i-school.repository.js';
import { UpdateSchoolUseCase } from './update-school.js';
import { SchoolMembershipActionForbiddenException } from '../../../../domain/exceptions/school-membership-action-forbidden.exception.js';
import { SchoolEmailDomainNotAllowedException } from '../../../../domain/exceptions/school-email-domain-not-allowed.exception.js';
import type { SchoolAuthorizationService } from '../../../services/school-authorization.service.js';

const schoolId = '11111111-1111-4111-8111-111111111111';
const otherSchoolId = '22222222-2222-4222-8222-222222222222';

const makeSchool = (id: string, name: string) =>
  School.reconstitute({
    id: id as UUID,
    name,
    phoneNumber: null,
    email: null,
    website: null,
    logo: null,
    status: SchoolStatus.ACTIVE,
    createdAt: new Date(2026, 0, 1),
    updatedAt: new Date(2026, 0, 1),
    createdBy: 'super-admin',
  });

const setup = () => {
  let stored = [makeSchool(schoolId, 'École test'), makeSchool(otherSchoolId, 'Autre école')];
  const repository: SchoolRepository = {
    findById: async (id) => stored.find((school) => school.id === id) ?? null,
    findByName: async (name) => stored.find((school) => school.name === name.trim()) ?? null,
    existsByName: async (name) => stored.some((school) => school.name === name.trim()),
    save: async (school) => {
      stored = stored.map((item) => item.id === school.id ? school : item);
      return school;
    },
    findAll: async () => stored,
    findByIds: async (ids) => stored.filter((school) => school.id && ids.includes(school.id)),
  };
  return { useCase: new UpdateSchoolUseCase(repository), stored: () => stored };
};

describe('UpdateSchoolUseCase', () => {
  it('updates and trims the supplied fields while retaining omitted fields', async () => {
    const { useCase, stored } = setup();
    const { school } = await useCase.handle({
      schoolId,
      name: '  Nouvelle école  ',
      email: ' contact@ecole.test ',
      website: 'https://ecole.test',
    });

    expect(school).toMatchObject({
      id: schoolId,
      name: 'Nouvelle école',
      phoneNumber: null,
      email: 'contact@ecole.test',
      website: 'https://ecole.test',
    });
    expect(stored()[0].name).toBe('Nouvelle école');
  });

  it('allows nullable contact fields to be cleared', async () => {
    const { useCase } = setup();
    await useCase.handle({ schoolId, phoneNumber: '  +33123456789  ' });
    const { school } = await useCase.handle({ schoolId, phoneNumber: null });
    expect(school.phoneNumber).toBeNull();
  });

  it('rejects a name already used by another school', async () => {
    const { useCase } = setup();
    await expect(useCase.handle({ schoolId, name: 'Autre école' })).rejects.toBeInstanceOf(
      SchoolNameAlreadyExistsException,
    );
  });

  it('requires at least one field and rejects a blank name', async () => {
    const { useCase } = setup();
    await expect(useCase.handle({ schoolId })).rejects.toBeInstanceOf(InvalidSchoolException);
    await expect(useCase.handle({ schoolId, name: '  ' })).rejects.toBeInstanceOf(InvalidSchoolException);
  });

  it('throws when the school does not exist', async () => {
    const { useCase } = setup();
    await expect(useCase.handle({ schoolId: '33333333-3333-4333-8333-333333333333', name: 'New' }))
      .rejects.toBeInstanceOf(SchoolNotFoundException);
  });
});

describe('UpdateSchoolUseCase, asked by the school administrator', () => {
  const adminId = '33333333-3333-4333-8333-333333333333';
  const build = (o: { admin?: boolean; blocked?: boolean; email?: string } = {}) => {
    const { useCase: plain, stored } = setup();
    const repository = (plain as unknown as { schools: SchoolRepository }).schools;
    const authorization = {
      assertSchoolAdmin: async () => {
        if (o.admin === false) throw new SchoolMembershipActionForbiddenException();
      },
      assertSchoolWritable: async () => {
        if (o.blocked) throw new InvalidSchoolException('School is blocked, this action is not allowed');
      },
    } as unknown as SchoolAuthorizationService;
    const users = { authenticationProfile: async () => ({ email: o.email ?? 'admin@ecole.test' }) };
    return { useCase: new UpdateSchoolUseCase(repository, authorization, users), stored };
  };
  const actor = { userId: adminId };

  it('lets the administrator edit its school', async () => {
    const { useCase } = build();
    const { school } = await useCase.handle({ actor, schoolId, phoneNumber: '+237 600 000 000' });
    expect(school.phoneNumber).toBe('+237 600 000 000');
  });

  it('refuses someone who is not the administrator of the school', async () => {
    const { useCase } = build({ admin: false });
    await expect(useCase.handle({ actor, schoolId, name: 'X' })).rejects.toBeInstanceOf(
      SchoolMembershipActionForbiddenException,
    );
  });

  it('refuses while the school is blocked', async () => {
    const { useCase } = build({ blocked: true });
    await expect(useCase.handle({ actor, schoolId, name: 'X' })).rejects.toBeInstanceOf(InvalidSchoolException);
  });

  it('refuses allowed domains that would leave out its own address', async () => {
    const { useCase } = build({ email: 'admin@ecole.test' });
    await expect(
      useCase.handle({ actor, schoolId, allowedDomains: ['autre.test'] }),
    ).rejects.toBeInstanceOf(SchoolEmailDomainNotAllowedException);
    const { school } = await useCase.handle({ actor, schoolId, allowedDomains: ['@Ecole.test', 'autre.test'] });
    expect(school.allowedDomains).toEqual(['ecole.test', 'autre.test']);
  });

  it('lets the platform administrator edit any school, whatever the domains', async () => {
    const { useCase } = build({ admin: false, blocked: true });
    const { school } = await useCase.handle({
      actor: { userId: 'root', platformAdmin: true },
      schoolId,
      allowedDomains: ['autre.test'],
    });
    expect(school.allowedDomains).toEqual(['autre.test']);
  });
});
