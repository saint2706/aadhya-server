import { Entity, Column, PrimaryGeneratedColumn, ManyToOne, JoinColumn } from 'typeorm';
import { CommonEntity } from './common.entity';
import { Person } from './person.entity';
import { Activity } from './activity.entity';
import { Visit } from './visit.entity';

export type ResponseKind = 'ANSWER' | 'OVERRIDE';

const nullableNumericTransformer = {
  to: (value?: number | null) => value ?? null,
  from: (value?: string | number | null) =>
    value === null || value === undefined ? null : Number(value),
};

@Entity('responses')
export class Response extends CommonEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  personId: string;

  @ManyToOne(() => Person, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'personId' })
  person: Person;

  @Column({ type: 'uuid', nullable: true })
  activityId: string | null;

  @ManyToOne(() => Activity, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'activityId' })
  activity?: Activity | null;

  @Column({ type: 'uuid', nullable: true })
  visitId: string | null;

  @ManyToOne(() => Visit, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'visitId' })
  visit?: Visit | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  domain: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  attribute: string;

  @Column({ type: 'jsonb', nullable: true })
  responseData: any; // Stores the actual answer/response given by the person

  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  previousScore: number; // Score before this response

  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  newScore: number; // Score after this response

  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  scoreChange: number; // Delta (newScore - previousScore)

  @Column({ type: 'integer', nullable: true })
  timeSpentSeconds: number; // Time spent on the activity in seconds

  @Column({ type: 'jsonb', nullable: true })
  metadata: any; // Any additional context or metadata about the response

  @Column({ type: 'varchar', length: 32, nullable: true })
  respondentRole: string | null;

  @Column({ type: 'smallint', nullable: true })
  target: number | null;

  @Column({
    type: 'numeric',
    precision: 4,
    scale: 3,
    nullable: true,
    transformer: nullableNumericTransformer,
  })
  strength: number | null;

  @Column({ type: 'varchar', length: 32, nullable: true })
  source: string | null;

  @Column({ type: 'boolean', nullable: true })
  profileHidden: boolean | null;

  @Column({ type: 'uuid', nullable: true })
  observerId: string | null;

  @Column({ type: 'boolean', default: false })
  imported: boolean;

  @Column({ type: 'boolean', default: false })
  idStub: boolean;

  @Column({ type: 'boolean', default: false })
  consentStub: boolean;

  @Column({
    type: 'numeric',
    precision: 6,
    scale: 2,
    nullable: true,
    transformer: nullableNumericTransformer,
  })
  setValue: number | null;

  @Column({ type: 'varchar', length: 16, default: 'ANSWER' })
  kind: ResponseKind;

  @Column({ type: 'smallint', nullable: true })
  answerCode: number | null;

  @Column({ type: 'integer', nullable: true })
  activityVersion: number | null;
}
