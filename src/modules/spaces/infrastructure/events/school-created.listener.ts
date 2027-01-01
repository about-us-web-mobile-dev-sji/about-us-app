import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import type { UUID } from 'node:crypto';
import { SCHOOL_CREATED, SchoolCreatedEvent } from '../../../school/application/events/school-created.event.js';
import { EnsureSchoolRootUseCase } from '../../application/use-cases/commands/ensure-school-root/ensure-school-root.js';

/** Every school gets its root space as soon as it exists. */
@Injectable()
export class SchoolCreatedListener {
  private readonly logger = new Logger(SchoolCreatedListener.name);

  constructor(private readonly ensureSchoolRoot: EnsureSchoolRootUseCase) {}

  @OnEvent(SCHOOL_CREATED)
  async handle(event: SchoolCreatedEvent): Promise<void> {
    try {
      await this.ensureSchoolRoot.handle({ schoolId: event.schoolId as UUID, name: event.schoolName });
    } catch (error) {
      // The school exists; its root can still be created later from the spaces screen.
      this.logger.error(`Root space not created for school ${event.schoolId}`, error as Error);
    }
  }
}
