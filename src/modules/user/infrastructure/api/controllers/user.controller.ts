import { UseGuards } from '@nestjs/common';
import { RolesGuard } from '../../../../auth/infrastructure/api/guard/roles.guard.js';
import { Roles } from '../../../../auth/infrastructure/api/decorators/roles.decorator.js';
import { GlobalRole } from '../../../../user/domain/enum/global-role.enum.js';
import { Body, Controller, Get, Param, Patch, Query } from '@nestjs/common';
import { ListUsers } from '../../../application/use-cases/queries/list-users/list-users.js';
import { ListUsersRequest } from '../dto/requests/list-users.request.js';
import { ListUsersResponse } from '../dto/responses/list-users.response.js';
import { UpdateUserStatus } from '../../../application/use-cases/commands/update-user-status/update-user-status.js';
import { UpdateUserStatusRequest } from '../dto/requests/update-user-status.request.js';
import { UpdateUserStatusResponse } from '../dto/responses/update-user-status.response.js';

// Platform administration only (the global AuthGuard authenticates first).
@UseGuards(RolesGuard)
@Roles(GlobalRole.SUPER_ADMIN)
@Controller('users')
export class UserController {

    constructor(
        private readonly listUsers: ListUsers,
        private readonly updateUserStatusUseCase: UpdateUserStatus
    ) {}

    @Get()
    async getAllUsers(
        @Query() listUsersRequest: ListUsersRequest,
    ): Promise<ListUsersResponse> {
        const listUsersInput = ListUsersRequest.toInput(listUsersRequest);
        const listUsersOutput = await this.listUsers.listAllUsers(listUsersInput);
        return ListUsersResponse.fromOutput(listUsersOutput);
    }

    @Patch(':userId/status')
    async updateUserStatus(@Param('userId') userId: string, @Body() updateUserStatusRequest: UpdateUserStatusRequest): Promise<UpdateUserStatusResponse> {
        const input = UpdateUserStatusRequest.toInput(userId, updateUserStatusRequest);
        const output = await this.updateUserStatusUseCase.updateUserStatus(input);
        return UpdateUserStatusResponse.fromOutput(output);
    }
}