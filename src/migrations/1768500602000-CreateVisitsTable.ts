import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateVisitsTable1768500602000 implements MigrationInterface {
  name = 'CreateVisitsTable1768500602000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "visits" (
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        "deletedAt" TIMESTAMP,
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "personId" uuid NOT NULL,
        "assessmentId" uuid,
        "source" varchar(32) NOT NULL DEFAULT 'LENS',
        "visitDate" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "openedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "closedAt" TIMESTAMPTZ,
        "scoreAtVisitStart" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "instrumentVersion" integer,
        "respondentRoles" jsonb,
        "idStub" boolean NOT NULL DEFAULT false,
        "consentStub" boolean NOT NULL DEFAULT false,
        CONSTRAINT "PK_visits_id" PRIMARY KEY ("id")
      )`,
    );

    await queryRunner.query(
      `ALTER TABLE "visits" ADD CONSTRAINT "FK_visits_personId"
       FOREIGN KEY ("personId") REFERENCES "person"("id")
       ON DELETE CASCADE ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `ALTER TABLE "visits" ADD CONSTRAINT "FK_visits_assessmentId"
       FOREIGN KEY ("assessmentId") REFERENCES "assessments"("id")
       ON DELETE SET NULL ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `CREATE INDEX "IDX_visits_personId_visitDate" ON "visits" ("personId", "visitDate")`,
    );

    await queryRunner.query(
      `CREATE INDEX "IDX_visits_person_assessment_closedAt" ON "visits" ("personId", "assessmentId", "closedAt")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_visits_person_assessment_closedAt"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_visits_personId_visitDate"`);
    await queryRunner.query(`ALTER TABLE "visits" DROP CONSTRAINT IF EXISTS "FK_visits_assessmentId"`);
    await queryRunner.query(`ALTER TABLE "visits" DROP CONSTRAINT IF EXISTS "FK_visits_personId"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "visits"`);
  }
}
