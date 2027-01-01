import { UseGuards } from '@nestjs/common';
import { RolesGuard } from '../../../../auth/infrastructure/api/guard/roles.guard.js';
import { Roles } from '../../../../auth/infrastructure/api/decorators/roles.decorator.js';
import { GlobalRole } from '../../../../user/domain/enum/global-role.enum.js';
import {
  BadRequestException,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  NotFoundException,
} from '@nestjs/common';
import type { UUID } from 'node:crypto';
import { ListEventLogs } from '../../../application/usecases/queries/list-event-log/list-event-logs.js';
import { GetEventLog } from '../../../application/usecases/command/get-event-log/get-event-log.js';
import { EventLogService } from '../../../application/services/event-log.service.js';
import {
  EventLogRequestMapper,
  type EventLogListRequest,
} from '../dto/requests/event-log.request.js';
import { EventLogResponseMapper } from '../dto/responses/event-log.response.js';
import { UserDirectory } from '../../../../user/application/user-directory.js';

// Platform administration only (the global AuthGuard authenticates first).
@UseGuards(RolesGuard)
@Roles(GlobalRole.SUPER_ADMIN)
@Controller('event-logs')
export class EventLogController {
  constructor(
    private readonly listEventLogs: ListEventLogs,
    private readonly getEventLog: GetEventLog,
    private readonly eventLogs: EventLogService,
    private readonly directory: UserDirectory,
  ) {}

  @Get()
  async list(@Query() request: EventLogListRequest) {
    const input = EventLogRequestMapper.toListInput(request);
    if (input.pagination && (input.pagination.page < 1 || input.pagination.limit < 1))
      throw new BadRequestException(
        'La page et la limite des journaux d\'événements doivent être positives.',
      );

    const output = await this.listEventLogs.execute(input);
    const users = await this.directory.summaries(output.items.map((log) => log.actorId));
    return EventLogResponseMapper.list(output, users);
  }

  /** Recomputes the audit chain: any modification or deletion is detected. */
  @Get('verify')
  verify() {
    return this.eventLogs.verifyChain();
  }

  @Get('aggregate/:entityType/:entityId')
  async findByAggregate(
    @Param('entityType') entityType: string,
    @Param('entityId', new ParseUUIDPipe({ version: '4' })) entityId: UUID,
  ) {
    const logs = await this.eventLogs.findByAggregate(entityType, entityId);
    const users = await this.directory.summaries(logs.map((log) => log.actorId));
    return logs.map((log) => EventLogResponseMapper.one(log, users));
  }

  @Get(':id')
  async findOne(@Param('id', new ParseUUIDPipe({ version: '4' })) id: UUID) {
    const log = await this.getEventLog.execute(id);
    if (!log) {
      throw new NotFoundException(
        "Le journal d'événement demandé est introuvable.",
      );
    }

    return EventLogResponseMapper.one(log, await this.directory.summaries([log.actorId]));
  }
}