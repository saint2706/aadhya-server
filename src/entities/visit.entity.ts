import { Entity, Column, PrimaryGeneratedColumn, ManyToOne, JoinColumn, Index } from 'typeorm';
import { CommonEntity } from './common.entity';
import { Person } from './person.entity';
import { Assessment } from './assessment.entity';

export type VisitSource = 'LENS' | 'SESSION' | 'REHEARSAL' | 'IMPORT';

@Entity('visits')
@Index('IDX_visits_personId_visitDate', ['personId', 'visitDate'])
export class Visit extends CommonEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  personId: string;

  @ManyToOne(() => Person, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'personId' })
  person: Person;

  @Column({ type: 'uuid', nullable: true })
  assessmentId: string | null;

  @ManyToOne(() => Assessment, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'assessmentId' })
  assessment?: Assessment | null;

  @Column({ type: 'varchar', length: 32, default: 'LENS' })
  source: VisitSource;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  visitDate: Date;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  openedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  closedAt: Date | null;

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  scoreAtVisitStart: Record<string, number>;

  @Column({ type: 'integer', nullable: true })
  instrumentVersion: number | null;

  @Column({ type: 'jsonb', nullable: true })
  respondentRoles: string[] | null;

  @Column({ type: 'uuid', nullable: true })
  observerId: string | null;

  @Column({ type: 'varchar', length: 32, nullable: true })
  sessionCode: string | null;

  @Column({ type: 'varchar', length: 128, nullable: true })
  sessionRole: string | null;

  @Column({ type: 'boolean', default: false })
  idStub: boolean;

  @Column({ type: 'boolean', default: false })
  consentStub: boolean;
}
