import { Body, Controller, Get, Param, Patch, Post, UseGuards, Req, UnauthorizedException } from '@nestjs/common';
import { CreateSchoolDto } from '../dto/create-school.dto.js';
import { RolesGuard } from '../../../../auth/infrastructure/api/guard/roles.guard.js';
import { CreateSchoolUseCase } from '../../../application/use-cases/commands/create-school/create-school.js';
import { ListSchoolsUseCase } from '../../../application/use-cases/queries/list-schools/list-schools.js';
import { Roles } from '../../../../auth/infrastructure/api/decorators/roles.decorator.js';
import { GlobalRole } from '../../../../user/domain/enum/global-role.enum.js';
import { AuthGuard, type AuthenticatedRequest } from '../../../../auth/infrastructure/api/guard/auth.guard.js';
import { SchoolResponseDto } from '../dto/responses/school-response.dto.js';
import { SchoolResponse } from '../dto/responses/school.response.js';
import { UpdateSchoolUseCase } from '../../../application/use-cases/commands/update-school/update-school.js';
import { UpdateSchoolDto } from '../dto/update-school.dto.js';
import { UserDirectory } from '../../../../user/application/user-directory.js';


@Controller('schools')
// GET /schools is open to every user: the use case returns all schools to the
// platform administrator and only their own schools to the others.
@UseGuards(AuthGuard, RolesGuard)
export class SchoolController {
  constructor(
    private readonly createSchool: CreateSchoolUseCase,
    private readonly listSchools: ListSchoolsUseCase,
    private readonly updateSchool: UpdateSchoolUseCase,
    private readonly directory: UserDirectory,
  ) {}

  @Get()
  async findAll(@Req() req: AuthenticatedRequest): Promise<SchoolResponse[]> {
    const userId = req.auth.subjectId;
    if (!userId) {
      throw new UnauthorizedException('User not authenticated');
    }

    const output = await this.listSchools.handle({
      userId,
      globalRole: req.auth.user.globalRole,
    });
    const users = await this.directory.summaries(output.schools.map((school) => school.createdBy));
    return SchoolResponseDto.fromOutput(output, users);
  }

  @Post()
  @Roles(GlobalRole.SUPER_ADMIN)
  async create(@Body() dto: CreateSchoolDto, @Req() req: AuthenticatedRequest) {
    const userId = req.auth.subjectId;

    if (!userId) {
      throw new UnauthorizedException('User not authenticated');
    }

    const school = await this.createSchool.handle({
      name: dto.name,
      address: dto.address,
      phoneNumber: dto.phoneNumber,
      email: dto.email,
      website: dto.website,
      logo: dto.logo,
      createdBy: userId,
    });
    return SchoolResponse.fromOutput(school, await this.directory.summaries([school.createdBy]));
  }

  /** Le super-administrateur, ou l'administrateur de l'école (vérifié par UpdateSchoolUseCase). */
  @Patch(':id')
  async update(@Param('id') id: string, @Body() dto: UpdateSchoolDto, @Req() req: AuthenticatedRequest) {
    const output = await this.updateSchool.handle({
      actor: {
        userId: req.auth.subjectId,
        platformAdmin: req.auth.user.globalRole === GlobalRole.SUPER_ADMIN,
      },
      schoolId: id,
      name: dto.name,
      phoneNumber: dto.phoneNumber,
      email: dto.email,
      website: dto.website,
      logo: dto.logo,
      allowedDomains: dto.allowedDomains,
    });
    return SchoolResponse.fromOutput(output.school, await this.directory.summaries([output.school.createdBy]));
  }
}
