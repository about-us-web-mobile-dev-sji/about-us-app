import { Controller, Get, UseGuards } from '@nestjs/common';
import { RolesGuard } from '../../../auth/infrastructure/api/guard/roles.guard.js';
import { Roles } from '../../../auth/infrastructure/api/decorators/roles.decorator.js';
import { GlobalRole } from '../../../user/domain/enum/global-role.enum.js';
import { GetDashboard } from '../../application/use-cases/queries/get-dashboard/get-dashboard.js';

@Controller('dashboard')
@UseGuards(RolesGuard)
@Roles(GlobalRole.SUPER_ADMIN)
export class DashboardController {
  constructor(private readonly getDashboard: GetDashboard) {}

  @Get()
  dashboard() {
    return this.getDashboard.handle();
  }
}
