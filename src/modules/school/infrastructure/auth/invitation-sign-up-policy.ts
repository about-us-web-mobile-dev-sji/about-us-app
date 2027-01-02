import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { SignUpPolicyRegistry } from '../../../auth/infrastructure/services/sign-up-policy.registry.js';
import { UserAccountService } from '../../../user/application/user-account.service.js';
import {
  SCHOOL_INVITATION_REPOSITORY,
  type SchoolInvitationRepository,
} from '../../domain/repositories/i-school-invitation.repository.js';
import { JoinSchoolsByDomainUseCase } from '../../application/use-cases/commands/join-schools-by-domain/join-schools-by-domain.js';

/**
 * Who may create an account: someone with a pending school invitation, or whose
 * address belongs to the allowed domains of an ACTIVE school. In the second case
 * the new account joins those schools as a member right away.
 */
@Injectable()
export class InvitationSignUpPolicy implements OnModuleInit {
  private readonly logger = new Logger(InvitationSignUpPolicy.name);

  constructor(
    @Inject(SignUpPolicyRegistry) private readonly registry: SignUpPolicyRegistry,
    @Inject(SCHOOL_INVITATION_REPOSITORY)
    private readonly invitations: SchoolInvitationRepository,
    private readonly joinByDomain: JoinSchoolsByDomainUseCase,
    private readonly users: UserAccountService,
  ) {}

  onModuleInit(): void {
    this.registry.register(
      async (email) =>
        (await this.invitations.hasPendingForEmail(email)) ||
        (await this.joinByDomain.schoolsAdmitting(email)).length > 0,
    );
  }

  @OnEvent('user.created')
  async joinSchoolsOfDomain(event: { subjectId: string }): Promise<void> {
    try {
      const profile = await this.users.authenticationProfile(event.subjectId);
      if (!profile) return;
      await this.joinByDomain.handle({ userId: profile.id, email: profile.email });
    } catch (error) {
      // The account exists; an administrator can still invite the person.
      this.logger.error(`Domain sign-up: ${event.subjectId} not added to its schools`, error as Error);
    }
  }
}
