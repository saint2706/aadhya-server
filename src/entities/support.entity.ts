import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import type { IntelligenceKey } from '../constants/intelligence.constants';
import type { PhysicalAttributeKey } from '../constants/physical.constants';

@Entity('supports')
export class Support {
  @PrimaryColumn({ type: 'varchar', length: 64 })
  id: string;

  @Column({ type: 'varchar', length: 255 })
  label: string;

  @Column({ type: 'text' })
  what: string;

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  helps: Partial<Record<IntelligenceKey, number>>;

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  physicalHelps: Partial<Record<PhysicalAttributeKey, number>>;

  @Column({ type: 'varchar', length: 128, nullable: true })
  source: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
