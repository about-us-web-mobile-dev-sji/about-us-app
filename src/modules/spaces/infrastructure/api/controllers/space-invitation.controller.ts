import {
  BadRequestException,
  Body,
  Controller,
  DefaultValuePipe,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { UUID } from 'node:crypto';
import {
  AuthGuard,
  type AuthenticatedRequest,
} from '../../../../auth/infrastructure/api/guard/auth.guard.js';
import { RolesGuard } from '../../../../auth/infrastructure/api/guard/roles.guard.js';
import { UserDirectory } from '../../../../user/application/user-directory.js';
import { InviteSchoolMemberUseCase } from '../../../../school/application/use-cases/commands/invite-school-member/invite-school-member.js';
import { ListSchoolInvitationsUseCase } from '../../../../school/application/use-cases/queries/list-school-invitations/list-school-invitations.js';
import { InviteSchoolMemberDto } from '../../../../school/infrastructure/api/dto/invite-school-member.dto.js';
import { InvitationResponse } from '../../../../school/infrastructure/api/dto/responses/invitation.response.js';
import { InvitationTrackingResponse } from '../../../../school/infrastructure/api/dto/responses/invitation-tracking.response.js';
import { InvitationStatus } from '../../../../school/domain/enums/invitation-status.enum.js';
import type { TrackedInvitationStatus } from '../../../../school/domain/repositories/i-school-invitation.repository.js';
import { GetSpaceUseCase } from '../../../application/use-cases/queries/get-space/get-space.js';
import {
  SpaceReadAccess,
  type SpaceActor,
} from '../../../application/services/space-read-access.js';

const TRACKED_STATUSES: string[] = [
  ...Object.values(InvitationStatus),
  'EXPIRED',
];

/**
 * Invitations sent by the manager of a space: the invitee joins the school and,
 * on acceptance, this space (InvitationAcceptedSpaceListener). Only someone who
 * may manage the space gets here; the school module then skips its own
 * administrator check for this space (`spaceManager`).
 */
@ApiTags('space-invitations')
@Controller('spaces/:spaceId/invitations')
@UseGuards(AuthGuard, RolesGuard)
@ApiBearerAuth()
export class SpaceInvitationController {
  constructor(
    private readonly invite: InviteSchoolMemberUseCase,
    private readonly list: ListSchoolInvitationsUseCase,
    private readonly getSpace: GetSpaceUseCase,
    private readonly readAccess: SpaceReadAccess,
    private readonly directory: UserDirectory,
  ) {}

  private actor(req: AuthenticatedRequest): SpaceActor {
    return {
      id: req.auth.subjectId as UUID,
      globalRole: req.auth.user.globalRole,
    };
  }

  /** The school of a space the actor may manage. */
  private async managedSchoolId(
    req: AuthenticatedRequest,
    spaceId: string,
  ): Promise<string> {
    await this.readAccess.assertCanManage(this.actor(req), spaceId as UUID);
    return (await this.getSpace.handle(spaceId as UUID)).schoolId;
  }

  @Post()
  @ApiOperation({ summary: 'Invite someone into the school and this space' })
  async create(
    @Param('spaceId') spaceId: string,
    @Body() dto: InviteSchoolMemberDto,
    @Req() req: AuthenticatedRequest,
  ) {
    const schoolId = await this.managedSchoolId(req, spaceId);
    const output = await this.invite.handle({
      schoolId,
      email: dto.email,
      performedBy: req.auth.subjectId,
      spaceId,
      spaceManager: true,
    });
    return InvitationResponse.fromOutput(output);
  }

  @Get()
  @ApiOperation({ summary: 'Invitations sent for this space' })
  async findAll(
    @Param('spaceId') spaceId: string,
    @Query('status') status: string | undefined,
    @Query('search') search: string | undefined,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Req() req: AuthenticatedRequest,
  ) {
    if (status !== undefined && !TRACKED_STATUSES.includes(status)) {
      throw new BadRequestException(
        'Status must be PENDING, ACCEPTED, CANCELLED or EXPIRED',
      );
    }
    const schoolId = await this.managedSchoolId(req, spaceId);
    const output = await this.list.handle({
      schoolId,
      performedBy: req.auth.subjectId,
      spaceId,
      spaceManager: true,
      status: status as TrackedInvitationStatus | undefined,
      search,
      pagination: { page, limit },
    });
    const users = await this.directory.summaries(
      output.items.flatMap(InvitationTrackingResponse.userIdsOf),
    );
    return {
      items: output.items.map((invitation) =>
        InvitationTrackingResponse.fromOutput(invitation, users),
      ),
      total: output.total,
      page: output.page,
      limit: output.limit,
      totalPages: output.totalPages,
    };
  }
}
