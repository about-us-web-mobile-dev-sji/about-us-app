import { EventEmitter2 } from '@nestjs/event-emitter';
import { InvitationSentEvent } from '../../../events/invitation-sent.event.js';
import { SCHOOL_CREATED, SchoolCreatedEvent } from '../../../events/school-created.event.js';
import type { CreateSchoolInput } from './create-school.input.js';
import type { CreateSchoolOutput } from './create-school.output.js';
import type { SchoolRepository } from '../../../../domain/repositories/i-school.repository.js';
import type { SchoolInvitationRepository } from '../../../../domain/repositories/i-school-invitation.repository.js';
import { School } from '../../../../domain/entities/school.entity.js';
import { SchoolInvitation } from '../../../../domain/entities/school-invitation.entity.js';
import { SchoolRole } from '../../../../domain/enums/school-role.enum.js';
import { SchoolNameAlreadyExistsException } from '../../../../domain/exceptions/school-name-already-exists.exception.js';
import { InvalidSchoolException } from '../../../../domain/exceptions/invalid-school.exception.js';
import { UnpersistedSchoolException } from '../../../../domain/exceptions/unpersisted-school.exception.js';

export class CreateSchoolUseCase {
  constructor(
    private readonly schools: SchoolRepository,
    private readonly invitations: SchoolInvitationRepository,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async handle(input: CreateSchoolInput): Promise<CreateSchoolOutput> {
    if (!input.name?.trim()) {
      throw new InvalidSchoolException('School name is required');
    }

    if (!input.createdBy?.trim()) {
      throw new InvalidSchoolException('createdBy is required');
    }

    const existingSchool = await this.schools.findByName(input.name.trim());
    if (existingSchool) {
      throw new SchoolNameAlreadyExistsException();
    }

    const school = School.create({
      name: input.name,
      phoneNumber: input.phoneNumber,
      email: input.email,
      website: input.website,
      logo: input.logo,
      createdBy: input.createdBy,
    });

    const savedSchool = await this.schools.save(school);
    const primitives = savedSchool.toPrimitives();
    if (!primitives.id) throw new UnpersistedSchoolException();

    // Root space of the school tree (spaces module), awaited so the tree is ready.
    await this.eventEmitter.emitAsync(
      SCHOOL_CREATED,
      new SchoolCreatedEvent(primitives.id, primitives.name),
    );

    if (primitives.email) {
      const { invitation, token } = SchoolInvitation.issue({
        schoolId: primitives.id,
        email: primitives.email,
        // The address given at creation is invited as the school administrator.
        role: SchoolRole.ADMIN,
        invitedBy: primitives.createdBy,
      });
      await this.invitations.save(invitation);

      this.eventEmitter.emit(
        'invitation.sent',
        new InvitationSentEvent(
          primitives.email,
          primitives.id,
          primitives.name,
          new Date(),
          token,
        ),
      );
    }

    return {
      id: primitives.id as `${string}-${string}-${string}-${string}-${string}`,
      name: primitives.name,
      phoneNumber: primitives.phoneNumber,
      email: primitives.email,
      website: primitives.website,
      logo: primitives.logo,
      status: primitives.status,
      createdAt: primitives.createdAt,
      updatedAt: primitives.updatedAt,
      createdBy: primitives.createdBy,
    };
  }
}