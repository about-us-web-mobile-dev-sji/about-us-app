import type { UUID } from 'node:crypto';

export interface ListRessourcesInput {
  /** Spaces to list, already checked for read access by the caller. */
  espaceIds: UUID[];
  search?: string;
}
