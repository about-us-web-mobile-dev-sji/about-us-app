import { Entity, Column, PrimaryGeneratedColumn, Index } from 'typeorm';
import { MembershipStatus } from '../../../domain/enums/membership-status.enum.js';
import { SchoolRole } from '../../../domain/enums/school-role.enum.js';
import { millisecondsTransformer } from '../../../../../shared/infrastructure/database/milliseconds.transformer.js';


// One membership per person and school (the code reads a single row).
@Index('uq_school_memberships_school_user', ['schoolId', 'userId'], { unique: true })
@Entity({ schema: 'school', name: 'school_memberships' })
export class SchoolMembershipEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'school_id' })
  schoolId!: string;

  @Column({ type: 'uuid', name: 'user_id' })
  userId!: string;

  @Column({
    type: 'enum',
    enum: SchoolRole,
    enumName: 'school_role',
    default: SchoolRole.MEMBER,
  })
  role!: SchoolRole;

  @Column({
    type: 'enum',
    enum: MembershipStatus,
    default: MembershipStatus.ACTIVE,
  })
  status!: MembershipStatus;

  @Column({ type: 'uuid', nullable: true, name: 'granted_by' })
  grantedBy!: string | null;

  @Column({
    type: 'bigint',
    name: 'granted_at',
    transformer: millisecondsTransformer,
  })
  grantedAt!: number;

  @Column({
    type: 'bigint',
    nullable: true,
    name: 'revoked_at',
    transformer: millisecondsTransformer,
  })
  revokedAt!: number | null;

  @Column({ type: 'uuid', nullable: true, name: 'revoked_by' })
  revokedBy!: string | null;

  /** Admitted outside the allowed domains (external person invited by an administrator). */
  @Column({ type: 'boolean', name: 'outside_domains', default: false })
  outsideDomains!: boolean;

}
