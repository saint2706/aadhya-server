import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateLensTables1768500500000 implements MigrationInterface {
  name = 'CreateLensTables1768500500000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "lens_assessments" (
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        "deletedAt" TIMESTAMP,
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "instrumentCode" character varying(32) NOT NULL,
        "instrumentVersion" character varying(16) NOT NULL,
        "subjectPersonId" uuid NOT NULL,
        "subjectStudentId" character varying(32),
        "respondentRole" character varying(16) NOT NULL,
        "observerCode" character varying(16) NOT NULL,
        "language" character varying(8) NOT NULL DEFAULT 'en',
        "schoolName" character varying(120),
        "nepStage" character varying(32),
        "status" character varying(16) NOT NULL DEFAULT 'in_progress',
        "answers" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "result" jsonb,
        "completedAt" TIMESTAMP,
        "createdByPersonId" uuid,
        CONSTRAINT "PK_lens_assessments_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_lens_assessments_subjectPersonId" FOREIGN KEY ("subjectPersonId") REFERENCES "person"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )`,
    );

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_lens_assessments_subjectPersonId" ON "lens_assessments" ("subjectPersonId")`,
    );

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_lens_assessments_subjectStudentId" ON "lens_assessments" ("subjectStudentId")`,
    );

    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "lens_consents" (
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        "deletedAt" TIMESTAMP,
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "studentId" character varying(32) NOT NULL,
        "school" character varying(16),
        "scopes" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "sample" boolean NOT NULL DEFAULT false,
        "withdrawnAt" TIMESTAMP,
        CONSTRAINT "PK_lens_consents_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_lens_consents_studentId" UNIQUE ("studentId")
      )`,
    );

    await queryRunner.query(
      `ALTER TABLE "responses" ADD COLUMN IF NOT EXISTS "responseCode" integer`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "responses" DROP COLUMN IF EXISTS "responseCode"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "lens_consents"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_lens_assessments_subjectStudentId"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_lens_assessments_subjectPersonId"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "lens_assessments"`);
  }
}
