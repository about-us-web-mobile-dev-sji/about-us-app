import { Inject, Injectable } from '@nestjs/common';
import { EventLog } from '../../domain/entities/event-log.js';
import {
  EVENT_LOG_REPOSITORY,
  type EventLogRepository,
} from '../../domain/repositories/event-log.repository.js';
import { RecordEventLogInput } from './record-event-log.input.js';
import { AuditChain } from '../../domain/services/audit-chain.js';
import type { UUID } from 'node:crypto';
import type { EventLogFilters, EventLogPagination, PaginatedEventLogs } from '../../domain/repositories/event-log.repository.js';


@Injectable()
export class EventLogService {
  constructor(
    @Inject(EVENT_LOG_REPOSITORY)
    private readonly eventLogRepository: EventLogRepository,
  ) {}

  async record(input: RecordEventLogInput): Promise<EventLog> {
    const eventLog = EventLog.create({
      ...input,
      payload: input.payload ?? {},
    });

    // Every entry joins the hash chain (non-repudiation, §4.5).
    return this.eventLogRepository.append((previous) => AuditChain.seal(eventLog, previous));
  }

  /**
   * Recomputes the whole chain. `brokenAt` is the first entry that was
   * modified, or whose predecessor was removed or altered.
   */
  async verifyChain(): Promise<{ valid: boolean; checked: number; brokenAt: { id: string; sequence: number | null } | null }> {
    const BATCH = 500;
    let previous: { sequence: number; hash: string } | null = null;
    let checked = 0;
    for (;;) {
      const entries = await this.eventLogRepository.chainAfter(previous?.sequence ?? 0, BATCH);
      if (entries.length === 0) return { valid: true, checked, brokenAt: null };
      const broken = AuditChain.firstBreak(entries, previous);
      if (broken) {
        return {
          valid: false,
          checked: checked + entries.indexOf(broken),
          brokenAt: { id: broken.id, sequence: broken.sequence ?? null },
        };
      }
      checked += entries.length;
      const last = entries[entries.length - 1];
      previous = { sequence: last.sequence!, hash: last.hash! };
    }
  }

  findByAggregate(
    entityType: string,
    entityId: UUID,
  ): Promise<EventLog[]> {
    return this.eventLogRepository.findByAggregate(entityType, entityId);
  }

  findAll(
    filters: EventLogFilters,
    pagination: EventLogPagination,
  ): Promise<PaginatedEventLogs> {
    return this.eventLogRepository.findAll(filters, pagination);
  }

  findById(id: string): Promise<EventLog | null> {
    return this.eventLogRepository.findById(id);
  }
}