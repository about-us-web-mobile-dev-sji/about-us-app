import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { AuditInterceptor } from './infrastructure/http/audit.interceptor.js';
import { EventLogService } from './application/services/event-log.service.js';
import { EVENT_LOG_REPOSITORY } from './domain/repositories/event-log.repository.js';
import { EventLogListener } from './infrastructure/events/event-log.listener.js';
import { DatabaseModule } from '../../shared/infrastructure/database/database.module.js';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserModule } from '../user/user.module.js';
import { EventLogEntity } from './infrastructure/persistence/typeorm/event-log.entity.js';
import { TypeormEventLogRepository } from './infrastructure/persistence/typeorm-event-log.repository.js';
import { EventLogController } from './infrastructure/api/controllers/event-log.controller.js';
import { ListEventLogs } from './application/usecases/queries/list-event-log/list-event-logs.js';
import { GetEventLog } from './application/usecases/command/get-event-log/get-event-log.js';
import { InvitationSentListener } from '../school/infrastructure/events/invitation-sent.listener.js';
import { InvitationAcceptedListener } from '../school/infrastructure/events/invitation-accepted.listener.js';
import { SchoolMemberRoleChangedListener } from '../school/infrastructure/events/school-member-role-changed.listener.js';

@Module({
  imports: [DatabaseModule, TypeOrmModule.forFeature([EventLogEntity]), UserModule],
  controllers: [EventLogController],
  providers: [
    EventLogService,
    // Records every change made through the API (non-repudiation, §4.5).
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
    ListEventLogs,
    GetEventLog,
    EventLogListener,
    InvitationSentListener,
    InvitationAcceptedListener,
    SchoolMemberRoleChangedListener,
    {
      provide: EVENT_LOG_REPOSITORY,
      useClass: TypeormEventLogRepository,
    },
  ],
  exports: [EventLogService],
})
export class EventModule {}