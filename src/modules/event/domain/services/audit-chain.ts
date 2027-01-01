import { createHash } from 'node:crypto';
import type { EventLog } from '../entities/event-log.js';

/** JSON with sorted keys, so that the same content always gives the same hash. */
function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null);
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
}

/**
 * Hash chain of the audit journal (cahier des charges §4.5, non-répudiation):
 * each entry stores the SHA-256 of its own content and of the previous entry's
 * hash. Changing, removing or inserting an entry breaks every hash after it.
 */
export const AuditChain = {
  hashOf(log: EventLog, sequence: number, previousHash: string | null): string {
    const content = canonical({
      id: log.id,
      name: log.name,
      message: log.message,
      entityType: log.entityType,
      entityId: log.entityId,
      actorId: log.actorId ?? null,
      payload: log.payload,
      occurredAt: log.occurredAt,
      sequence,
      previousHash,
    });
    return createHash('sha256').update(content).digest('hex');
  },

  seal(log: EventLog, previous: { sequence: number; hash: string } | null): EventLog {
    const sequence = (previous?.sequence ?? 0) + 1;
    const previousHash = previous?.hash ?? null;
    return log.sealed(sequence, previousHash, AuditChain.hashOf(log, sequence, previousHash));
  },

  /** First entry whose link or hash does not match, or null when the chain is intact. */
  firstBreak(
    entries: EventLog[],
    previous: { sequence: number; hash: string } | null,
  ): EventLog | null {
    let last = previous;
    for (const entry of entries) {
      const expectedSequence = (last?.sequence ?? 0) + 1;
      const expectedPrevious = last?.hash ?? null;
      if (
        entry.sequence !== expectedSequence ||
        (entry.previousHash ?? null) !== expectedPrevious ||
        entry.hash !== AuditChain.hashOf(entry, expectedSequence, expectedPrevious)
      ) {
        return entry;
      }
      last = { sequence: entry.sequence, hash: entry.hash };
    }
    return null;
  },
};
