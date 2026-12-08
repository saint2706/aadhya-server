import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { CommonEntity } from './common.entity';

@Entity('lens_consents')
export class LensConsent extends CommonEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 32, unique: true })
  studentId: string;

  @Column({ type: 'varchar', length: 16, nullable: true })
  school?: string | null;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  scopes: string[];

  @Column({ type: 'boolean', default: false })
  sample: boolean;

  @Column({ type: 'timestamp', nullable: true })
  withdrawnAt?: Date | null;
}
