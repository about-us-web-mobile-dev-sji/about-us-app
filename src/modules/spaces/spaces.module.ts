import { Module, forwardRef } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { UserModule } from '../user/user.module.js';
import { TypeOrmModule, getRepositoryToken } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { DatabaseModule } from '../../shared/infrastructure/database/database.module.js';
import { SpaceEntity } from './infrastructure/persistence/typeorm/space.entity.js';
import { SpaceMembershipEntity } from './infrastructure/persistence/typeorm/space-membership.entity.js';
import { TypeormSpaceRepository } from './infrastructure/persistence/typeorm-space.repository.js';
import { TypeormSpaceTreeTransaction } from './infrastructure/persistence/typeorm-space-tree-transaction.js';
import {
  SPACE_TREE_TRANSACTION,
  type SpaceTreeTransaction,
} from './application/ports/space-tree-transaction.js';
import { TypeormSpaceMembershipRepository } from './infrastructure/persistence/typeorm-space-membership.repository.js';
import { SchoolCreatedListener } from './infrastructure/events/school-created.listener.js';
import { EnsureSchoolRootUseCase } from './application/use-cases/commands/ensure-school-root/ensure-school-root.js';
import { CreateSpaceUseCase } from './application/use-cases/commands/create-space/create-space.js';
import { InsertParentUseCase } from './application/use-cases/commands/insert-parent/insert-parent.js';
import { MoveSpaceUseCase } from './application/use-cases/commands/move-space/move-space.js';
import { ArchiveSpaceUseCase } from './application/use-cases/commands/archive-space/archive-space.js';
import { RestoreSpaceUseCase } from './application/use-cases/commands/restore-space/restore-space.js';
import { DeleteSpaceUseCase } from './application/use-cases/commands/delete-space/delete-space.js';
import { AddMemberUseCase } from './application/use-cases/commands/add-member/add-member.js';
import { RemoveMemberUseCase } from './application/use-cases/commands/remove-member/remove-member.js';
import { AssignManagerUseCase } from './application/use-cases/commands/assign-manager/assign-manager.js';
import { RemoveManagerUseCase } from './application/use-cases/commands/remove-manager/remove-manager.js';
import { UpdateMemberDesignationUseCase } from './application/use-cases/commands/update-member-designation/update-member-designation.js';
import { PurgeSchoolSpaceTreeUseCase } from './application/use-cases/commands/purge-school-space-tree/purge-school-space-tree.js';
import { GetSpaceUseCase } from './application/use-cases/queries/get-space/get-space.js';
import { GetChildrenUseCase } from './application/use-cases/queries/get-children/get-children.js';
import { GetSubtreeUseCase } from './application/use-cases/queries/get-subtree/get-subtree.js';
import { GetPathToRootUseCase } from './application/use-cases/queries/get-path-to-root/get-path-to-root.js';
import { GetSchoolTreeUseCase } from './application/use-cases/queries/get-school-tree/get-school-tree.js';
import { GetMembersUseCase } from './application/use-cases/queries/get-members/get-members.js';
import { GetEffectiveManagersUseCase } from './application/use-cases/queries/get-effective-managers/get-effective-managers.js';
import { CanManageUseCase } from './application/use-cases/queries/can-manage/can-manage.js';
import { GetEffectiveMemberDesignationUseCase } from './application/use-cases/queries/get-effective-member-designation/get-effective-member-designation.js';
import { GetSpacesByDesignationKeyUseCase } from './application/use-cases/queries/get-spaces-by-designation-key/get-spaces-by-designation-key.js';
import { SpaceController } from './infrastructure/api/controllers/space.controller.js';
import { SpaceMembershipController } from './infrastructure/api/controllers/space-membership.controller.js';
import { SpaceInvitationController } from './infrastructure/api/controllers/space-invitation.controller.js';
import { InvitationAcceptedSpaceListener } from './infrastructure/events/invitation-accepted-space.listener.js';
import { SchoolMemberJoinedListener } from './infrastructure/events/school-member-joined.listener.js';
import { SpaceDesignationController } from './infrastructure/api/controllers/space-designation.controller.js';
import {
  SPACE_REPOSITORY,
  type SpaceRepository,
} from './domain/repositories/i-space.repository.js';
import {
  SPACE_MEMBERSHIP_REPOSITORY,
  type SpaceMembershipRepository,
} from './domain/repositories/i-space-membership.repository.js';
import {
  SPACE_AUTHORIZATION_GATEWAY,
  type SpaceAuthorizationGateway,
} from './application/ports/space-authorization.gateway.js';
import { SpaceAuthorizationGatewayImpl } from './infrastructure/services/space-authorization.gateway.js';
import { UserAccountService } from '../user/application/user-account.service.js';
import { APP_FILTER } from '@nestjs/core';
import { ReadableSpacesResolver } from './application/services/readable-spaces.resolver.js';
import { SpaceReadAccess } from './application/services/space-read-access.js';
import { SchoolModule } from '../school/school.module.js';
import { SchoolAccessService } from '../school/application/services/school-access.service.js';
import {
  SCHOOL_MEMBERSHIP_GATEWAY,
  type SchoolMembershipGateway,
} from './application/ports/school-membership.gateway.js';
import { SchoolMembershipGatewayImpl } from './infrastructure/services/school-membership.gateway.js';
import { SpaceExceptionFilter } from './infrastructure/api/space-exception.filter.js';

@Module({
  imports: [
    DatabaseModule,
    TypeOrmModule.forFeature([SpaceEntity, SpaceMembershipEntity]),
    AuthModule,
    UserModule,
    forwardRef(() => SchoolModule),
  ],
  controllers: [SpaceController, SpaceMembershipController, SpaceDesignationController, SpaceInvitationController],
  exports: [
    EnsureSchoolRootUseCase,
    PurgeSchoolSpaceTreeUseCase,
    CanManageUseCase,
    GetSpaceUseCase,
    GetChildrenUseCase,
    GetSubtreeUseCase,
    GetPathToRootUseCase,
    GetSchoolTreeUseCase,
    SPACE_REPOSITORY,
    SPACE_MEMBERSHIP_REPOSITORY,
    SPACE_AUTHORIZATION_GATEWAY,
    ReadableSpacesResolver,
  ],
  providers: [
    SchoolCreatedListener,
    InvitationAcceptedSpaceListener,
    SchoolMemberJoinedListener,
    {
      provide: SCHOOL_MEMBERSHIP_GATEWAY,
      useFactory: (schools: SchoolAccessService) => new SchoolMembershipGatewayImpl(schools),
      inject: [SchoolAccessService],
    },
    ReadableSpacesResolver,
    {
      provide: SPACE_TREE_TRANSACTION,
      useFactory: (dataSource: DataSource) => new TypeormSpaceTreeTransaction(dataSource),
      inject: [DataSource],
    },
    {
      provide: SPACE_REPOSITORY,
      useFactory: (repo: Repository<SpaceEntity>) =>
        new TypeormSpaceRepository(repo),
      inject: [getRepositoryToken(SpaceEntity)],
    },
    {
      provide: SPACE_MEMBERSHIP_REPOSITORY,
      useFactory: (repo: Repository<SpaceMembershipEntity>) =>
        new TypeormSpaceMembershipRepository(repo),
      inject: [getRepositoryToken(SpaceMembershipEntity)],
    },
    {
      provide: CanManageUseCase,
      useFactory: (spaces: SpaceRepository, memberships: SpaceMembershipRepository, schools: SchoolMembershipGateway) =>
        new CanManageUseCase(spaces, memberships, schools),
      inject: [SPACE_REPOSITORY, SPACE_MEMBERSHIP_REPOSITORY, SCHOOL_MEMBERSHIP_GATEWAY],
    },
    {
      provide: SPACE_AUTHORIZATION_GATEWAY,
      useFactory: (
        canManage: CanManageUseCase,
        users: UserAccountService,
        spaces: SpaceRepository,
        schools: SchoolMembershipGateway,
      ) => new SpaceAuthorizationGatewayImpl(canManage, users, spaces, schools),
      inject: [CanManageUseCase, UserAccountService, SPACE_REPOSITORY, SCHOOL_MEMBERSHIP_GATEWAY],
    },
    {
      provide: SpaceReadAccess,
      useFactory: (
        spaces: SpaceRepository,
        memberships: SpaceMembershipRepository,
        schools: SchoolMembershipGateway,
        authorization: SpaceAuthorizationGateway,
        canManage: CanManageUseCase,
      ) => new SpaceReadAccess(spaces, memberships, schools, authorization, canManage),
      inject: [SPACE_REPOSITORY, SPACE_MEMBERSHIP_REPOSITORY, SCHOOL_MEMBERSHIP_GATEWAY, SPACE_AUTHORIZATION_GATEWAY, CanManageUseCase],
    },
    {
      provide: EnsureSchoolRootUseCase,
      useFactory: (spaces: SpaceRepository) => new EnsureSchoolRootUseCase(spaces),
      inject: [SPACE_REPOSITORY],
    },
    {
      provide: CreateSpaceUseCase,
      useFactory: (spaces: SpaceRepository, auth: SpaceAuthorizationGateway) =>
        new CreateSpaceUseCase(spaces, auth),
      inject: [SPACE_REPOSITORY, SPACE_AUTHORIZATION_GATEWAY],
    },
    {
      provide: InsertParentUseCase,
      useFactory: (auth: SpaceAuthorizationGateway, tree: SpaceTreeTransaction) =>
        new InsertParentUseCase(auth, tree),
      inject: [SPACE_AUTHORIZATION_GATEWAY, SPACE_TREE_TRANSACTION],
    },
    {
      provide: MoveSpaceUseCase,
      useFactory: (auth: SpaceAuthorizationGateway, tree: SpaceTreeTransaction) =>
        new MoveSpaceUseCase(auth, tree),
      inject: [SPACE_AUTHORIZATION_GATEWAY, SPACE_TREE_TRANSACTION],
    },
    {
      provide: ArchiveSpaceUseCase,
      useFactory: (spaces: SpaceRepository, auth: SpaceAuthorizationGateway) =>
        new ArchiveSpaceUseCase(spaces, auth),
      inject: [SPACE_REPOSITORY, SPACE_AUTHORIZATION_GATEWAY],
    },
    {
      provide: RestoreSpaceUseCase,
      useFactory: (spaces: SpaceRepository, auth: SpaceAuthorizationGateway) =>
        new RestoreSpaceUseCase(spaces, auth),
      inject: [SPACE_REPOSITORY, SPACE_AUTHORIZATION_GATEWAY],
    },
    {
      provide: DeleteSpaceUseCase,
      useFactory: (auth: SpaceAuthorizationGateway, tree: SpaceTreeTransaction) =>
        new DeleteSpaceUseCase(auth, tree),
      inject: [SPACE_AUTHORIZATION_GATEWAY, SPACE_TREE_TRANSACTION],
    },
    {
      provide: AddMemberUseCase,
      useFactory: (
        spaces: SpaceRepository,
        memberships: SpaceMembershipRepository,
        auth: SpaceAuthorizationGateway,
        schools: SchoolMembershipGateway,
      ) => new AddMemberUseCase(spaces, memberships, auth, schools),
      inject: [SPACE_REPOSITORY, SPACE_MEMBERSHIP_REPOSITORY, SPACE_AUTHORIZATION_GATEWAY, SCHOOL_MEMBERSHIP_GATEWAY],
    },
    {
      provide: RemoveMemberUseCase,
      useFactory: (
        spaces: SpaceRepository,
        memberships: SpaceMembershipRepository,
        auth: SpaceAuthorizationGateway,
      ) => new RemoveMemberUseCase(spaces, memberships, auth),
      inject: [SPACE_REPOSITORY, SPACE_MEMBERSHIP_REPOSITORY, SPACE_AUTHORIZATION_GATEWAY],
    },
    {
      provide: AssignManagerUseCase,
      useFactory: (
        spaces: SpaceRepository,
        memberships: SpaceMembershipRepository,
        auth: SpaceAuthorizationGateway,
        schools: SchoolMembershipGateway,
      ) => new AssignManagerUseCase(spaces, memberships, auth, schools),
      inject: [SPACE_REPOSITORY, SPACE_MEMBERSHIP_REPOSITORY, SPACE_AUTHORIZATION_GATEWAY, SCHOOL_MEMBERSHIP_GATEWAY],
    },
    {
      provide: RemoveManagerUseCase,
      useFactory: (
        spaces: SpaceRepository,
        memberships: SpaceMembershipRepository,
        auth: SpaceAuthorizationGateway,
      ) => new RemoveManagerUseCase(spaces, memberships, auth),
      inject: [SPACE_REPOSITORY, SPACE_MEMBERSHIP_REPOSITORY, SPACE_AUTHORIZATION_GATEWAY],
    },
    {
      provide: UpdateMemberDesignationUseCase,
      useFactory: (spaces: SpaceRepository, auth: SpaceAuthorizationGateway) =>
        new UpdateMemberDesignationUseCase(spaces, auth),
      inject: [SPACE_REPOSITORY, SPACE_AUTHORIZATION_GATEWAY],
    },
    {
      provide: PurgeSchoolSpaceTreeUseCase,
      useFactory: (spaces: SpaceRepository, memberships: SpaceMembershipRepository) =>
        new PurgeSchoolSpaceTreeUseCase(spaces, memberships),
      inject: [SPACE_REPOSITORY, SPACE_MEMBERSHIP_REPOSITORY],
    },
    {
      provide: GetSpaceUseCase,
      useFactory: (spaces: SpaceRepository) => new GetSpaceUseCase(spaces),
      inject: [SPACE_REPOSITORY],
    },
    {
      provide: GetChildrenUseCase,
      useFactory: (spaces: SpaceRepository) => new GetChildrenUseCase(spaces),
      inject: [SPACE_REPOSITORY],
    },
    {
      provide: GetSubtreeUseCase,
      useFactory: (spaces: SpaceRepository) => new GetSubtreeUseCase(spaces),
      inject: [SPACE_REPOSITORY],
    },
    {
      provide: GetPathToRootUseCase,
      useFactory: (spaces: SpaceRepository) => new GetPathToRootUseCase(spaces),
      inject: [SPACE_REPOSITORY],
    },
    {
      provide: GetSchoolTreeUseCase,
      useFactory: (spaces: SpaceRepository) => new GetSchoolTreeUseCase(spaces),
      inject: [SPACE_REPOSITORY],
    },
    {
      provide: GetMembersUseCase,
      useFactory: (spaces: SpaceRepository, memberships: SpaceMembershipRepository, schools: SchoolMembershipGateway) =>
        new GetMembersUseCase(spaces, memberships, schools),
      inject: [SPACE_REPOSITORY, SPACE_MEMBERSHIP_REPOSITORY, SCHOOL_MEMBERSHIP_GATEWAY],
    },
    {
      provide: GetEffectiveManagersUseCase,
      useFactory: (spaces: SpaceRepository, memberships: SpaceMembershipRepository, schools: SchoolMembershipGateway) =>
        new GetEffectiveManagersUseCase(spaces, memberships, schools),
      inject: [SPACE_REPOSITORY, SPACE_MEMBERSHIP_REPOSITORY, SCHOOL_MEMBERSHIP_GATEWAY],
    },
    {
      provide: GetEffectiveMemberDesignationUseCase,
      useFactory: (spaces: SpaceRepository) => new GetEffectiveMemberDesignationUseCase(spaces),
      inject: [SPACE_REPOSITORY],
    },
    {
      provide: GetSpacesByDesignationKeyUseCase,
      useFactory: (spaces: SpaceRepository) => new GetSpacesByDesignationKeyUseCase(spaces),
      inject: [SPACE_REPOSITORY],
    },
    { provide: APP_FILTER, useClass: SpaceExceptionFilter },
  ],
})
export class SpacesModule {}
