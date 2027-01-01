import type { UUID } from 'node:crypto';
import type { SpaceRepository } from '../../domain/repositories/i-space.repository.js';

export const SPACE_TREE_TRANSACTION = Symbol('SPACE_TREE_TRANSACTION');

export interface SpaceTreeWork {
  /** Repository bound to the transaction: every read and write goes through it. */
  spaces: SpaceRepository;
  /**
   * Serializes structural changes of one school's tree until the transaction
   * ends, so two concurrent moves cannot create a cycle or stale paths.
   */
  lockSchoolTree(schoolId: UUID): Promise<void>;
}

/** Runs a change of the space tree atomically: all of it or nothing. */
export interface SpaceTreeTransaction {
  run<T>(work: (tx: SpaceTreeWork) => Promise<T>): Promise<T>;
}
