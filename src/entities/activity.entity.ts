import { Entity, Column, PrimaryGeneratedColumn, ManyToOne, JoinColumn } from 'typeorm';
import { CommonEntity } from './common.entity';
import { Assessment } from './assessment.entity';

export interface ActivityMetadata {
  key?: string;
  label?: string;
  icon?: string;
  title?: string;
  subtitle?: string;
  snippet?: string;
  description?: string;
  paragraph1?: string;
  paragraph2?: string;
  media?: string;
  [extra: string]: unknown;
}

export type AssessmentKind = 'INTELLIGENCE' | 'VISION' | 'PHYSICAL';

@Entity('activities')
export class Activity extends CommonEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  assessmentId: string;

  @ManyToOne(() => Assessment, (assessment) => assessment.activities, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'assessmentId' })
  assessment: Assessment;

  @Column()
  type: string;

  @Column()
  domain: string;

  @Column({ nullable: true })
  attribute: string;

  @Column({ type: 'jsonb', nullable: true })
  metadata: ActivityMetadata;

  @Column({ type: 'varchar', length: 128, nullable: true })
  itemKey: string | null;

  @Column({ type: 'integer', default: 1 })
  version: number;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @Column({ type: 'varchar', length: 32, nullable: true })
  intelligence: string | null;

  @Column({ type: 'varchar', length: 32, nullable: true })
  assessmentKind: AssessmentKind | null;

  @Column({ type: 'jsonb', nullable: true })
  roleWeights: Record<string, number> | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  contentHash: string | null;
}
