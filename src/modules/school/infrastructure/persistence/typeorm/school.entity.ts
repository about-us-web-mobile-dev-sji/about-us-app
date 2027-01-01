import { Entity, Column, PrimaryGeneratedColumn } from 'typeorm';
import { SchoolStatus } from '../../../domain/enums/school-status.enum.js';
import { millisecondsTransformer } from '../../../../../shared/infrastructure/database/milliseconds.transformer.js';
import type { UUID } from 'node:crypto';

@Entity({ schema: 'school', name: 'schools' })
export class SchoolEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: UUID;

  @Column({ type: 'varchar', length: 200, unique: true })
  name!: string;

  @Column({ type: 'varchar', length: 50, nullable: true, name: 'phone_number' })
  phoneNumber!: string | null;

  @Column({ type: 'varchar', length: 320, nullable: true })
  email!: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  website!: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  logo!: string | null;

  @Column({ type: 'jsonb', name: 'allowed_domains', default: () => "'[]'::jsonb" })
  allowedDomains!: string[];

  @Column({
    type: 'enum',
    enum: SchoolStatus,
    default: SchoolStatus.ACTIVE,
  })
  status!: SchoolStatus;

  @Column({
    type: 'bigint',
    name: 'created_at',
    transformer: millisecondsTransformer,
  })
  createdAt!: number;

  @Column({
    type: 'bigint',
    name: 'updated_at',
    transformer: millisecondsTransformer,
  })
  updatedAt!: number;

  @Column({ type: 'uuid', name: 'created_by' })
  createdBy!: string;
}