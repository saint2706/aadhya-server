import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import type { IntelligenceKey } from '../constants/intelligence.constants';
import type { PhysicalAttributeKey } from '../constants/physical.constants';

@Entity('roles')
export class Role {
  @PrimaryColumn({ type: 'varchar', length: 32 })
  id: string;

  @Column({ type: 'varchar', length: 255 })
  name: string;

  @Column({ type: 'varchar', length: 255 })
  family: string;

  @Column({ type: 'varchar', length: 128 })
  stream: string;

  @Column({ type: 'jsonb' })
  demand: Record<IntelligenceKey, number>;

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  physicalMinimums: Partial<Record<PhysicalAttributeKey, number>>;

  @Column({ type: 'boolean', default: false })
  colourVisionCheck: boolean;

  @Column({ type: 'varchar', length: 128, nullable: true })
  source: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  tagging: string | null;

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  legalConditions: string[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
