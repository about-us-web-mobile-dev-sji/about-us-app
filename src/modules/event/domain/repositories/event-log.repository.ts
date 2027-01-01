import { EventLog } from '../entities/event-log.js';
import type { UUID } from 'node:crypto';
import type { PaginatedResult, PaginationParams } from '../../../../shared/domain/pagination.js';

export const EVENT_LOG_REPOSITORY = Symbol('EVENT_LOG_REPOSITORY');

export interface EventLogFilters {
  entityType?: string;
  search?: string;
}

export type EventLogPagination = PaginationParams;
export type PaginatedEventLogs = PaginatedResult<EventLog>;

export interface ChainLink {
  sequence: number;
  hash: string;
}

export interface EventLogRepository {
  save(eventLog: EventLog): Promise<void>;
  /**
   * Appends an entry at the end of the audit chain. Appends are serialized:
   * `seal` receives the current last link and returns the entry to store.
   */
  append(seal: (previous: ChainLink | null) => EventLog): Promise<EventLog>;
  /** Chained entries in order, starting after `afterSequence`. */
  chainAfter(afterSequence: number, limit: number): Promise<EventLog[]>;
  findById(id: string): Promise<EventLog | null>;
  findAll(
    filters: EventLogFilters,
    pagination: EventLogPagination,
  ): Promise<PaginatedEventLogs>;
  findByAggregate(
    aggregateType: string,
    aggregateId: UUID,
  ): Promise<EventLog[]>;
}