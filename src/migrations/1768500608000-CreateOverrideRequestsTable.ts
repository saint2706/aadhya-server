import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateOverrideRequestsTable1768500608000 implements MigrationInterface {
  name = 'CreateOverrideRequestsTable1768500608000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "override_requests" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "personId" uuid NOT NULL,
        "intelligence" varchar(32) NOT NULL,
        "currentValue" numeric(6, 2) NOT NULL,
        "requestedValue" numeric(6, 2) NOT NULL,
        "reason" text NOT NULL,
        "requestedBy" uuid NOT NULL,
        "requestedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "status" varchar(32) NOT NULL DEFAULT 'PENDING',
        "appliedBy" uuid,
        "appliedAt" TIMESTAMPTZ,
        "confirmedBy" uuid,
        "confirmedAt" TIMESTAMPTZ,
        "rejectedBy" uuid,
        "rejectedReason" text,
        "responseId" uuid,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_override_requests_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_override_requests_personId" FOREIGN KEY ("personId") REFERENCES "person"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_override_requests_requestedBy" FOREIGN KEY ("requestedBy") REFERENCES "person"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_override_requests_responseId" FOREIGN KEY ("responseId") REFERENCES "responses"("id") ON DELETE SET NULL ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_override_requests_personId_status"
      ON "override_requests" ("personId", "status")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_override_requests_personId_status"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "override_requests"`);
  }
}
