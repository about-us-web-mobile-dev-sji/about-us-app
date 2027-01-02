import {
  Controller,
  Get,
  Post,
  Delete,
  Put,
  Param,
  Body,
  Query,
  UseGuards,
  Req,
  ParseUUIDPipe,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { AuthGuard } from '../../../../auth/infrastructure/api/guard/auth.guard.js';
import { RolesGuard } from '../../../../auth/infrastructure/api/guard/roles.guard.js';
import type { AuthenticatedRequest } from '../../../../auth/infrastructure/api/guard/auth.guard.js';
import { AddMemberDto, AssignManagerDto, SpaceMembershipResponseDto, GetEffectiveManagersResponseDto, GetEffectiveMemberDesignationResponseDto, PaginatedResponseDto, GetChildrenQueryDto } from '../dto/space.dto.js';
import { AddMemberUseCase } from '../../../application/use-cases/commands/add-member/add-member.js';
import { RemoveMemberUseCase } from '../../../application/use-cases/commands/remove-member/remove-member.js';
import { AssignManagerUseCase } from '../../../application/use-cases/commands/assign-manager/assign-manager.js';
import { RemoveManagerUseCase } from '../../../application/use-cases/commands/remove-manager/remove-manager.js';
import { GetMembersUseCase } from '../../../application/use-cases/queries/get-members/get-members.js';
import { GetEffectiveManagersUseCase } from '../../../application/use-cases/queries/get-effective-managers/get-effective-managers.js';
import { CanManageUseCase } from '../../../application/use-cases/queries/can-manage/can-manage.js';
import { GetEffectiveMemberDesignationUseCase } from '../../../application/use-cases/queries/get-effective-member-designation/get-effective-member-designation.js';
import type { UUID } from 'node:crypto';
import { UserDirectory } from '../../../../user/application/user-directory.js';
import { SpaceReadAccess, type SpaceActor } from '../../../application/services/space-read-access.js';

@ApiTags('space-memberships')
@Controller('spaces/:spaceId/members')
@UseGuards(AuthGuard, RolesGuard)
@ApiBearerAuth()
export class SpaceMembershipController {
  constructor(
    private readonly addMemberUseCase: AddMemberUseCase,
    private readonly removeMemberUseCase: RemoveMemberUseCase,
    private readonly assignManagerUseCase: AssignManagerUseCase,
    private readonly removeManagerUseCase: RemoveManagerUseCase,
    private readonly getMembersUseCase: GetMembersUseCase,
    private readonly getEffectiveManagersUseCase: GetEffectiveManagersUseCase,
    private readonly canManageUseCase: CanManageUseCase,
    private readonly getEffectiveDesignationUseCase: GetEffectiveMemberDesignationUseCase,
    private readonly directory: UserDirectory,
    private readonly readAccess: SpaceReadAccess,
  ) {}

  private actor(req: AuthenticatedRequest): SpaceActor {
    return { id: req.auth.subjectId as UUID, globalRole: req.auth.user.globalRole };
  }

  private async present(membership: unknown): Promise<SpaceMembershipResponseDto> {
    const users = await this.directory.summaries(SpaceMembershipResponseDto.userIdsOf(membership));
    return SpaceMembershipResponseDto.fromDomain(membership, users);
  }

  @Post()
  @ApiOperation({ summary: 'Add a member to the space' })
  @ApiResponse({ status: 201, type: SpaceMembershipResponseDto })
  async add(@Param('spaceId') spaceId: string, @Body() dto: AddMemberDto, @Req() req: AuthenticatedRequest) {
    const result = await this.addMemberUseCase.handle({
      spaceId: spaceId as UUID,
      userId: dto.userId as UUID,
      role: dto.role,
      actorId: req.auth.subjectId as UUID,
    });
    return this.present(result);
  }

  @Put('manager')
  @ApiOperation({ summary: 'Assign a manager to the space' })
  @ApiResponse({ status: 201, type: SpaceMembershipResponseDto })
  async assignManager(@Param('spaceId') spaceId: string, @Body() dto: AssignManagerDto, @Req() req: AuthenticatedRequest) {
    const result = await this.assignManagerUseCase.handle({
      spaceId: spaceId as UUID,
      userId: dto.userId as UUID,
      actorId: req.auth.subjectId as UUID,
    });
    return this.present(result);
  }

  @Delete('manager')
  @ApiOperation({ summary: 'Remove the manager from the space' })
  @ApiResponse({ status: 200, type: SpaceMembershipResponseDto })
  async removeManager(@Param('spaceId') spaceId: string, @Req() req: AuthenticatedRequest) {
    const result = await this.removeManagerUseCase.handle({
      spaceId: spaceId as UUID,
      actorId: req.auth.subjectId as UUID,
    });
    return this.present(result);
  }

  // Déclarée après DELETE manager : sinon « manager » serait pris pour un identifiant.
  @Delete(':userId')
  @ApiOperation({ summary: 'Remove a member from the space' })
  @ApiResponse({ status: 200, type: SpaceMembershipResponseDto })
  async remove(@Param('spaceId') spaceId: string, @Param('userId', ParseUUIDPipe) userId: string, @Req() req: AuthenticatedRequest) {
    const result = await this.removeMemberUseCase.handle({
      spaceId: spaceId as UUID,
      userId: userId as UUID,
      actorId: req.auth.subjectId as UUID,
    });
    return this.present(result);
  }

  @Get()
  @ApiOperation({ summary: 'Get members of the space' })
  @ApiResponse({ status: 200, type: PaginatedResponseDto<SpaceMembershipResponseDto> })
  async getMembers(@Param('spaceId') spaceId: string, @Query() query: GetChildrenQueryDto, @Req() req: AuthenticatedRequest) {
    await this.readAccess.assertCanManage(this.actor(req), spaceId as UUID);
    const result = await this.getMembersUseCase.handle({
      spaceId: spaceId as UUID,
      page: query.page,
      limit: query.limit,
      status: query.status as any,
      role: query.kind as any,
    });
    const users = await this.directory.summaries(result.items.flatMap(SpaceMembershipResponseDto.userIdsOf));
    return {
      ...result,
      items: result.items.map((membership) => SpaceMembershipResponseDto.fromDomain(membership, users)),
    };
  }

  @Get('effective-managers')
  @ApiOperation({ summary: 'Get effective managers (direct + inherited)' })
  @ApiResponse({ status: 200, type: GetEffectiveManagersResponseDto })
  async getEffectiveManagers(@Param('spaceId') spaceId: string, @Req() req: AuthenticatedRequest) {
    await this.readAccess.assertCanReadSpace(this.actor(req), spaceId as UUID);
    const result = await this.getEffectiveManagersUseCase.handle({ spaceId: spaceId as UUID });
    const memberships = [...(result.directManager ? [result.directManager] : []), ...result.inheritedManagers];
    const users = await this.directory.summaries(memberships.flatMap(SpaceMembershipResponseDto.userIdsOf));
    return {
      spaceId: result.spaceId,
      directManager: result.directManager ? SpaceMembershipResponseDto.fromDomain(result.directManager, users) : null,
      inheritedManagers: result.inheritedManagers.map((membership) => SpaceMembershipResponseDto.fromDomain(membership, users)),
    };
  }

  @Get('can-manage/:userId')
  @ApiOperation({ summary: 'Check if user can manage this space' })
  @ApiResponse({ status: 200 })
  async checkCanManage(@Param('spaceId') spaceId: string, @Param('userId') userId: string, @Req() req: AuthenticatedRequest) {
    await this.readAccess.assertCanManage(this.actor(req), spaceId as UUID);
    const result = await this.canManageUseCase.handle(userId as UUID, spaceId as UUID);
    return { canManage: result.canManage };
  }

  @Get('effective-designation')
  @ApiOperation({ summary: 'Get effective member designation (local or inherited)' })
  @ApiResponse({ status: 200, type: GetEffectiveMemberDesignationResponseDto })
  async getEffectiveDesignation(@Param('spaceId') spaceId: string, @Req() req: AuthenticatedRequest) {
    await this.readAccess.assertCanReadSpace(this.actor(req), spaceId as UUID);
    const result = await this.getEffectiveDesignationUseCase.handle({ spaceId: spaceId as UUID });
    return {
      spaceId: result.spaceId,
      localDesignation: result.localDesignation ? { key: result.localDesignation.key, singular: result.localDesignation.singular, plural: result.localDesignation.plural } : null,
      effectiveDesignation: result.effectiveDesignation ? { key: result.effectiveDesignation.key, singular: result.effectiveDesignation.singular, plural: result.effectiveDesignation.plural } : null,
      inheritedFromSpaceId: result.inheritedFromSpaceId ?? null,
    };
  }
}