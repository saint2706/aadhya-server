import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import type { PermissionAction, PermissionScope, UserRole } from '../access/access.constants';

@Entity('role_permissions')
@Unique('UQ_role_permissions_role_action', ['role', 'action'])
export class RolePermission {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 32 })
  role: UserRole;

  @Column({ type: 'varchar', length: 64 })
  action: PermissionAction;

  @Column({ type: 'varchar', length: 32 })
  scope: PermissionScope;

  @CreateDateColumn({ type: 'timestamp' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamp' })
  updatedAt: Date;
}
