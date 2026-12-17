import { Entity, Column, PrimaryGeneratedColumn, OneToOne, OneToMany } from 'typeorm';
import { CommonEntity } from '../entities/common.entity';
import { Intelligence } from './intelligence.entity';
import { Personality } from './personality.entity';
import { Physical } from './physical.entity';
import { Financial } from './financial.entity';
import { Relationships } from './relationships.entity';

@Entity()
export class Person extends CommonEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  name: string;

  @Column()
  yob: number; // year of birth

  @Column({ unique: true })
  username: string;

  // select: false keeps the hash out of every query; only login opts in with addSelect.
  @Column({ select: false })
  password: string; // hashed password

  @Column({ default: 'STUDENT' })
  role: string;

  @Column({ type: 'varchar', length: 32, nullable: true })
  gender?: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  shade?: string | null;

  @Column({ type: 'jsonb', nullable: true })
  metadata?: Record<string, any> | null;

  @OneToOne(() => Intelligence, (intelligence) => intelligence.person)
  intelligence?: Intelligence;

  @OneToOne(() => Personality, (personality) => personality.person)
  personality?: Personality;

  @OneToOne(() => Physical, (physical) => physical.person)
  physical?: Physical;

  @OneToOne(() => Financial, (financial) => financial.person)
  financial?: Financial;

  @OneToMany(() => Relationships, (relationships) => relationships.person)
  relationships?: Relationships[];
}
