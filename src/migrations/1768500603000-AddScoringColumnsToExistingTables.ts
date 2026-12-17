import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddScoringColumnsToExistingTables1768500603000 implements MigrationInterface {
  name = 'AddScoringColumnsToExistingTables1768500603000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. assessments: code (unique nullable) and activeVersion (nullable)
    await queryRunner.query(`ALTER TABLE "assessments" ADD COLUMN IF NOT EXISTS "code" varchar(64)`);
    await queryRunner.query(
      `ALTER TABLE "assessments" ADD COLUMN IF NOT EXISTS "activeVersion" integer`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessments" ADD CONSTRAINT "UQ_assessments_code" UNIQUE ("code")`,
    );

    // 2. activities: itemKey, version, isActive, intelligence, assessmentKind, roleWeights, contentHash
    await queryRunner.query(
      `ALTER TABLE "activities" ADD COLUMN IF NOT EXISTS "itemKey" varchar(128)`,
    );
    await queryRunner.query(
      `ALTER TABLE "activities" ADD COLUMN IF NOT EXISTS "version" integer NOT NULL DEFAULT 1`,
    );
    await queryRunner.query(
      `ALTER TABLE "activities" ADD COLUMN IF NOT EXISTS "isActive" boolean NOT NULL DEFAULT true`,
    );
    await queryRunner.query(
      `ALTER TABLE "activities" ADD COLUMN IF NOT EXISTS "intelligence" varchar(32)`,
    );
    await queryRunner.query(
      `ALTER TABLE "activities" ADD COLUMN IF NOT EXISTS "assessmentKind" varchar(32)`,
    );
    await queryRunner.query(
      `ALTER TABLE "activities" ADD COLUMN IF NOT EXISTS "roleWeights" jsonb`,
    );
    await queryRunner.query(
      `ALTER TABLE "activities" ADD COLUMN IF NOT EXISTS "contentHash" varchar(64)`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_activities_assessment_version_itemKey"
       ON "activities" ("assessmentId", "version", "itemKey")
       WHERE "itemKey" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_activities_assessment_isActive_version"
       ON "activities" ("assessmentId", "isActive", "version")`,
    );

    // 3. responses: evidence-step, visit, role, override, import columns; allow nullable activityId for OVERRIDE/IMPORT
    await queryRunner.query(`ALTER TABLE "responses" ALTER COLUMN "activityId" DROP NOT NULL`);
    await queryRunner.query(`ALTER TABLE "responses" ADD COLUMN IF NOT EXISTS "visitId" uuid`);
    await queryRunner.query(
      `ALTER TABLE "responses" ADD COLUMN IF NOT EXISTS "respondentRole" varchar(32)`,
    );
    await queryRunner.query(`ALTER TABLE "responses" ADD COLUMN IF NOT EXISTS "target" smallint`);
    await queryRunner.query(
      `ALTER TABLE "responses" ADD COLUMN IF NOT EXISTS "strength" numeric(4, 3)`,
    );
    await queryRunner.query(
      `ALTER TABLE "responses" ADD COLUMN IF NOT EXISTS "source" varchar(32)`,
    );
    await queryRunner.query(
      `ALTER TABLE "responses" ADD COLUMN IF NOT EXISTS "profileHidden" boolean`,
    );
    await queryRunner.query(`ALTER TABLE "responses" ADD COLUMN IF NOT EXISTS "observerId" uuid`);
    await queryRunner.query(
      `ALTER TABLE "responses" ADD COLUMN IF NOT EXISTS "imported" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "responses" ADD COLUMN IF NOT EXISTS "consentStub" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "responses" ADD COLUMN IF NOT EXISTS "setValue" numeric(6, 2)`,
    );
    await queryRunner.query(
      `ALTER TABLE "responses" ADD COLUMN IF NOT EXISTS "kind" varchar(16) NOT NULL DEFAULT 'ANSWER'`,
    );
    await queryRunner.query(
      `ALTER TABLE "responses" ADD COLUMN IF NOT EXISTS "answerCode" smallint`,
    );
    await queryRunner.query(
      `ALTER TABLE "responses" ADD COLUMN IF NOT EXISTS "activityVersion" integer`,
    );
    await queryRunner.query(
      `ALTER TABLE "responses" ADD CONSTRAINT "FK_responses_visitId"
       FOREIGN KEY ("visitId") REFERENCES "visits"("id")
       ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_responses_visitId" ON "responses" ("visitId")`);
    await queryRunner.query(
      `CREATE INDEX "IDX_responses_personId_visitId" ON "responses" ("personId", "visitId")`,
    );

    // 4. intelligence + physical: add meta jsonb nullable
    await queryRunner.query(`ALTER TABLE "intelligence" ADD COLUMN IF NOT EXISTS "meta" jsonb`);
    await queryRunner.query(`ALTER TABLE "physical" ADD COLUMN IF NOT EXISTS "meta" jsonb`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // 4. intelligence + physical
    await queryRunner.query(`ALTER TABLE "physical" DROP COLUMN IF EXISTS "meta"`);
    await queryRunner.query(`ALTER TABLE "intelligence" DROP COLUMN IF EXISTS "meta"`);

    // 3. responses
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_responses_personId_visitId"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_responses_visitId"`);
    await queryRunner.query(
      `ALTER TABLE "responses" DROP CONSTRAINT IF EXISTS "FK_responses_visitId"`,
    );
    await queryRunner.query(`ALTER TABLE "responses" DROP COLUMN IF EXISTS "activityVersion"`);
    await queryRunner.query(`ALTER TABLE "responses" DROP COLUMN IF EXISTS "answerCode"`);
    await queryRunner.query(`ALTER TABLE "responses" DROP COLUMN IF EXISTS "kind"`);
    await queryRunner.query(`ALTER TABLE "responses" DROP COLUMN IF EXISTS "setValue"`);
    await queryRunner.query(`ALTER TABLE "responses" DROP COLUMN IF EXISTS "consentStub"`);
    await queryRunner.query(`ALTER TABLE "responses" DROP COLUMN IF EXISTS "imported"`);
    await queryRunner.query(`ALTER TABLE "responses" DROP COLUMN IF EXISTS "observerId"`);
    await queryRunner.query(`ALTER TABLE "responses" DROP COLUMN IF EXISTS "profileHidden"`);
    await queryRunner.query(`ALTER TABLE "responses" DROP COLUMN IF EXISTS "source"`);
    await queryRunner.query(`ALTER TABLE "responses" DROP COLUMN IF EXISTS "strength"`);
    await queryRunner.query(`ALTER TABLE "responses" DROP COLUMN IF EXISTS "target"`);
    await queryRunner.query(`ALTER TABLE "responses" DROP COLUMN IF EXISTS "respondentRole"`);
    await queryRunner.query(`ALTER TABLE "responses" DROP COLUMN IF EXISTS "visitId"`);
    await queryRunner.query(`ALTER TABLE "responses" ALTER COLUMN "activityId" SET NOT NULL`);

    // 2. activities
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_activities_assessment_isActive_version"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_activities_assessment_version_itemKey"`);
    await queryRunner.query(`ALTER TABLE "activities" DROP COLUMN IF EXISTS "contentHash"`);
    await queryRunner.query(`ALTER TABLE "activities" DROP COLUMN IF EXISTS "roleWeights"`);
    await queryRunner.query(`ALTER TABLE "activities" DROP COLUMN IF EXISTS "assessmentKind"`);
    await queryRunner.query(`ALTER TABLE "activities" DROP COLUMN IF EXISTS "intelligence"`);
    await queryRunner.query(`ALTER TABLE "activities" DROP COLUMN IF EXISTS "isActive"`);
    await queryRunner.query(`ALTER TABLE "activities" DROP COLUMN IF EXISTS "version"`);
    await queryRunner.query(`ALTER TABLE "activities" DROP COLUMN IF EXISTS "itemKey"`);

    // 1. assessments
    await queryRunner.query(
      `ALTER TABLE "assessments" DROP CONSTRAINT IF EXISTS "UQ_assessments_code"`,
    );
    await queryRunner.query(`ALTER TABLE "assessments" DROP COLUMN IF EXISTS "activeVersion"`);
    await queryRunner.query(`ALTER TABLE "assessments" DROP COLUMN IF EXISTS "code"`);
  }
}
