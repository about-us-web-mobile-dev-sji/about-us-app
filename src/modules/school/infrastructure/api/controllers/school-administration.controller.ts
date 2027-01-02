import { Controller, Param, Patch, Request, UnauthorizedException, UseGuards, Body } from '@nestjs/common';
import { ReplaceSchoolAdminDto } from '../dto/replace-school-admin.dto.js';
import { UpdateSchoolDto } from '../dto/update-school.dto.js';
import { ReplaceSchoolAdministratorUseCase } from '../../../application/use-cases/commands/replace-school-administrator/replace-school-administrator.js';
import { Roles } from '../../../../auth/infrastructure/api/decorators/roles.decorator.js';
import { RolesGuard } from '../../../../auth/infrastructure/api/guard/roles.guard.js';
import { GlobalRole } from '../../../../user/domain/enum/global-role.enum.js';
import { AuthGuard, type AuthenticatedRequest } from '../../../../auth/infrastructure/api/guard/auth.guard.js';
import { ReplaceAdministratorResponse } from '../dto/responses/replace-administrator.response.js';
import { ToggleSchoolStatus } from '../../../application/use-cases/commands/toggle-school-status/toggle-school-status.js';
import { UpdateSchoolUseCase } from '../../../application/use-cases/commands/update-school/update-school.js';
import { SchoolResponse } from '../dto/responses/school.response.js';
import { SchoolStatus } from '../../../domain/enums/school-status.enum.js';
import type { UUID } from 'crypto';
import { UserDirectory } from '../../../../user/application/user-directory.js';


@Controller('schools')
@UseGuards(AuthGuard, RolesGuard)
export class SchoolAdministrationController {
  constructor(
    private readonly replaceAdmin: ReplaceSchoolAdministratorUseCase,
    private readonly toggleStatus: ToggleSchoolStatus,
    private readonly updateSchool: UpdateSchoolUseCase,
    private readonly directory: UserDirectory,
  ) {}

  /** Même route que SchoolController.update : le super-administrateur ou l'administrateur de l'école. */
  @Patch(':schoolId')
  async update(
    @Param('schoolId') schoolId: string,
    @Body() dto: UpdateSchoolDto,
    @Request() req: AuthenticatedRequest,
  ) {
    const output = await this.updateSchool.handle({
      ...dto,
      schoolId,
      actor: {
        userId: req.auth.subjectId,
        platformAdmin: req.auth.user.globalRole === GlobalRole.SUPER_ADMIN,
      },
    });
    return SchoolResponse.fromOutput(output.school, await this.directory.summaries([output.school.createdBy]));
  }

  @Patch(':schoolId/administrator')
  @Roles(GlobalRole.SUPER_ADMIN)
  async replaceAdministrator(
    @Param('schoolId') schoolId: UUID,
    @Body() dto: ReplaceSchoolAdminDto,
    @Request() req: AuthenticatedRequest,
  ) {
    const userId = req.auth.user.id;
    if (!userId) {
      throw new UnauthorizedException('User not authenticated');
    }

    const output = await this.replaceAdmin.handle({
      schoolId,
      newAdminUserId: dto.newAdminUserId,
      performedBy: userId,
    });
    const users = await this.directory.summaries([output.previousAdminUserId, output.newAdminUserId]);
    return ReplaceAdministratorResponse.fromOutput(output, users);
  }

  @Patch(':id/toggle-block')
  @Roles(GlobalRole.SUPER_ADMIN)
  async toggleBlock(@Param('id') id: string) {
    const output = await this.toggleStatus.handle({ schoolId: id });
    return SchoolResponse.fromOutput(output.school, await this.directory.summaries([output.school.createdBy]));
  }

  @Patch(':id/disable')
  @Roles(GlobalRole.SUPER_ADMIN)
  async disable(@Param('id') id: string) {
    const output = await this.toggleStatus.handle({
      schoolId: id,
      status: SchoolStatus.BLOCKED,
    });
    return SchoolResponse.fromOutput(output.school, await this.directory.summaries([output.school.createdBy]));
  }
}