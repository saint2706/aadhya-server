import { MigrationInterface, QueryRunner } from 'typeorm';
import {
  DEFAULT_LINK_TYPE_PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
} from '../access/access.constants';

export class CreateAccessControlTablesAndMigrateRoles1768500607000 implements MigrationInterface {
  name = 'CreateAccessControlTablesAndMigrateRoles1768500607000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Safely migrate legacy person.role values into spec 4.1 canonical roles
    await queryRunner.query(
      `UPDATE "person" SET "role" = 'STUDENT' WHERE LOWER("role") IN ('user', 'student')`,
    );
    await queryRunner.query(
      `UPDATE "person" SET "role" = 'TEACHER' WHERE LOWER("role") IN ('educator', 'facilitator', 'teacher')`,
    );
    await queryRunner.query(`UPDATE "person" SET "role" = 'PARENT' WHERE LOWER("role") = 'parent'`);
    await queryRunner.query(
      `UPDATE "person" SET "role" = 'EMPLOYER' WHERE LOWER("role") = 'employer'`,
    );
    await queryRunner.query(
      `UPDATE "person" SET "role" = 'URF_ADMIN' WHERE LOWER("role") IN ('urf_admin', 'admin')`,
    );
    await queryRunner.query(`ALTER TABLE "person" ALTER COLUMN "role" SET DEFAULT 'STUDENT'`);

    // 2. Create role_permissions table (spec 4.2 matrix)
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "role_permissions" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "role" varchar(32) NOT NULL,
        "action" varchar(64) NOT NULL,
        "scope" varchar(32) NOT NULL,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_role_permissions_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_role_permissions_role_action" UNIQUE ("role", "action")
      )
    `);

    // 3. Create link_type_permissions table (spec 4.5 data-driven link permissions)
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "link_type_permissions" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "linkType" varchar(64) NOT NULL,
        "action" varchar(64) NOT NULL,
        "active" boolean NOT NULL DEFAULT true,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_link_type_permissions_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_link_type_permissions_linkType_action" UNIQUE ("linkType", "action")
      )
    `);

    // 4. Add index on relationships for fast (personId, relatedPersonId, relationType) permission lookups
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_relationships_person_related_type"
      ON "relationships" ("personId", "relatedPersonId", "relationType")
    `);

    // 5. Seed role_permissions idempotently
    for (const row of DEFAULT_ROLE_PERMISSIONS) {
      await queryRunner.query(
        `INSERT INTO "role_permissions" ("role", "action", "scope")
         VALUES ($1, $2, $3)
         ON CONFLICT ("role", "action") DO NOTHING`,
        [row.role, row.action, row.scope],
      );
    }

    // 6. Seed link_type_permissions idempotently
    for (const row of DEFAULT_LINK_TYPE_PERMISSIONS) {
      await queryRunner.query(
        `INSERT INTO "link_type_permissions" ("linkType", "action", "active")
         VALUES ($1, $2, $3)
         ON CONFLICT ("linkType", "action") DO NOTHING`,
        [row.linkType, row.action, row.active],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_relationships_person_related_type"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "link_type_permissions"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "role_permissions"`);
    await queryRunner.query(`ALTER TABLE "person" ALTER COLUMN "role" DROP DEFAULT`);
  }
}
