import type { DataSource } from 'typeorm';
import type { SpaceTreeTransaction, SpaceTreeWork } from '../../application/ports/space-tree-transaction.js';
import { TypeormSpaceRepository } from './typeorm-space.repository.js';
import { SpaceEntity } from './typeorm/space.entity.js';

export class TypeormSpaceTreeTransaction implements SpaceTreeTransaction {
  constructor(private readonly dataSource: DataSource) {}

  run<T>(work: (tx: SpaceTreeWork) => Promise<T>): Promise<T> {
    return this.dataSource.transaction((manager) =>
      work({
        spaces: new TypeormSpaceRepository(manager.getRepository(SpaceEntity)),
        lockSchoolTree: async (schoolId) => {
          await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`space-tree:${schoolId}`]);
        },
      }),
    );
  }
}
