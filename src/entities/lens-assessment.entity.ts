import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { CommonEntity } from './common.entity';
import { Person } from './person.entity';
import type { ScoringResult } from '../lens/types/instrument';

@Entity('lens_assessments')
export class LensAssessment extends CommonEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 32 })
  instrumentCode: string;

  @Column({ type: 'varchar', length: 16 })
  instrumentVersion: string;

  @Column({ type: 'uuid' })
  subjectPersonId: string;

  @ManyToOne(() => Person, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'subjectPersonId' })
  subjectPerson?: Person;

  @Column({ type: 'varchar', length: 32, nullable: true })
  subjectStudentId?: string | null;

  @Column({ type: 'varchar', length: 16 })
  respondentRole: string;

  @Column({ type: 'varchar', length: 16 })
  observerCode: string;

  @Column({ type: 'varchar', length: 8, default: 'en' })
  language: string;

  @Column({ type: 'varchar', length: 120, nullable: true })
  schoolName?: string | null;

  @Column({ type: 'varchar', length: 32, nullable: true })
  nepStage?: string | null;

  @Column({ type: 'varchar', length: 16, default: 'in_progress' })
  status: string;

  @Column({ type: 'jsonb', default: () => "'{}'" })
  answers: Record<string, number>;

  @Column({ type: 'jsonb', nullable: true })
  result?: ScoringResult | null;

  @Column({ type: 'timestamp', nullable: true })
  completedAt?: Date | null;

  @Column({ type: 'uuid', nullable: true })
  createdByPersonId?: string | null;
}
