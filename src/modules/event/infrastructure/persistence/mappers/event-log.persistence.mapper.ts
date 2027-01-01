import { EventLog } from '../../../domain/entities/event-log.js';
import type { EventLogEntity } from '../typeorm/event-log.entity.js';

export const EventLogPersistenceMapper = {
  toEntity(log: EventLog): EventLogEntity {
    return {
      id: log.id,
      name: log.name,
      message: log.message,
      entityType: log.entityType,
      entityId: log.entityId,
      actorId: log.actorId ?? null,
      payload: log.payload,
      occurredAt: log.occurredAt,
      sequence: log.sequence === undefined ? null : String(log.sequence),
      previousHash: log.previousHash ?? null,
      hash: log.hash ?? null,
    };
  },

  toDomain(row: EventLogEntity): EventLog {
    return EventLog.reconstitute({
      id: row.id,
      name: row.name,
      message: row.message,
      entityType: row.entityType,
      entityId: row.entityId,
      actorId: row.actorId ?? undefined,
      payload: row.payload,
      occurredAt: row.occurredAt,
      sequence: row.sequence === null || row.sequence === undefined ? undefined : Number(row.sequence),
      previousHash: row.previousHash,
      hash: row.hash ?? undefined,
    });
  },
};