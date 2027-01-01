import { EventLog } from '../../domain/entities/event-log.js';
import type {
  ChainLink,
  EventLogRepository,
} from '../../domain/repositories/event-log.repository.js';
import type { UUID } from 'node:crypto';
import type {
  EventLogFilters,
  EventLogPagination,
  PaginatedEventLogs,
} from '../../domain/repositories/event-log.repository.js';

export class InMemoryEventLogRepository implements EventLogRepository {
  private readonly eventLogs: EventLog[] = [];

  async save(eventLog: EventLog): Promise<void> {
    this.eventLogs.push(eventLog);
  }

  async append(seal: (previous: ChainLink | null) => EventLog): Promise<EventLog> {
    const chained = this.eventLogs.filter((log) => log.sequence !== undefined);
    const last = chained[chained.length - 1];
    const sealed = seal(last ? { sequence: last.sequence!, hash: last.hash! } : null);
    this.eventLogs.push(sealed);
    return sealed;
  }

  async chainAfter(afterSequence: number, limit: number): Promise<EventLog[]> {
    return this.eventLogs
      .filter((log) => log.sequence !== undefined && log.sequence > afterSequence)
      .sort((a, b) => a.sequence! - b.sequence!)
      .slice(0, limit);
  }

  /** Test helper: replaces a stored entry (to simulate tampering). */
  replace(entry: EventLog): void {
    const index = this.eventLogs.findIndex((log) => log.id === entry.id);
    this.eventLogs[index] = entry;
  }

  async findById(id: string): Promise<EventLog | null> {
    return this.eventLogs.find((eventLog) => eventLog.id === id) ?? null;
  }

  async findAll(
    filters: EventLogFilters,
    pagination: EventLogPagination,
  ): Promise<PaginatedEventLogs> {
    const filtered = this.eventLogs.filter((eventLog) => {
      const matchesType =
        !filters.entityType || eventLog.entityType === filters.entityType;
      const search = filters.search?.toLowerCase();
      const matchesSearch =
        !search ||
        [
          eventLog.name,
          eventLog.message,
          eventLog.entityType,
          eventLog.entityId,
          eventLog.actorId ?? '',
          JSON.stringify(eventLog.payload),
        ].some((value) => value.toLowerCase().includes(search));
      return matchesType && matchesSearch;
    });
    const start = (pagination.page - 1) * pagination.limit;

    return {
      items: filtered.slice(start, start + pagination.limit),
      total: filtered.length,
      page: pagination.page,
      limit: pagination.limit,
      totalPages: Math.ceil(filtered.length / pagination.limit),
    };
  }

  async findByAggregate(
    entityType: string,
    entityId: UUID,
  ): Promise<EventLog[]> {
    return this.eventLogs.filter(
      (eventLog) =>
        eventLog.entityType === entityType &&
        eventLog.entityId === entityId,
    );
  }
}