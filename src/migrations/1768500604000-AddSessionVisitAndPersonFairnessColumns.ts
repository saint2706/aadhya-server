import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddSessionVisitAndPersonFairnessColumns1768500604000 implements MigrationInterface {
  name = 'AddSessionVisitAndPersonFairnessColumns1768500604000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. visits: track observerId, sessionCode, sessionRole for SESSION visits
    await queryRunner.query(`ALTER TABLE "visits" ADD COLUMN IF NOT EXISTS "observerId" uuid`);
    await queryRunner.query(
      `ALTER TABLE "visits" ADD COLUMN IF NOT EXISTS "sessionCode" varchar(32)`,
    );
    await queryRunner.query(
      `ALTER TABLE "visits" ADD COLUMN IF NOT EXISTS "sessionRole" varchar(128)`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_visits_person_source_date_observer"
       ON "visits" ("personId", "source", "visitDate", "observerId")`,
    );

    // 2. person: nullable gender and shade for fairness reporting
    await queryRunner.query(`ALTER TABLE "person" ADD COLUMN IF NOT EXISTS "gender" varchar(32)`);
    await queryRunner.query(`ALTER TABLE "person" ADD COLUMN IF NOT EXISTS "shade" varchar(64)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "person" DROP COLUMN IF EXISTS "shade"`);
    await queryRunner.query(`ALTER TABLE "person" DROP COLUMN IF EXISTS "gender"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_visits_person_source_date_observer"`);
    await queryRunner.query(`ALTER TABLE "visits" DROP COLUMN IF EXISTS "sessionRole"`);
    await queryRunner.query(`ALTER TABLE "visits" DROP COLUMN IF EXISTS "sessionCode"`);
    await queryRunner.query(`ALTER TABLE "visits" DROP COLUMN IF EXISTS "observerId"`);
  }
}
