import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import type { LinkType, PermissionAction } from '../access/access.constants';

@Entity('link_type_permissions')
@Unique('UQ_link_type_permissions_linkType_action', ['linkType', 'action'])
export class LinkTypePermission {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 64 })
  linkType: LinkType;

  @Column({ type: 'varchar', length: 64 })
  action: PermissionAction;

  @Column({ type: 'boolean', default: true })
  active: boolean;

  @CreateDateColumn({ type: 'timestamp' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamp' })
  updatedAt: Date;
}
