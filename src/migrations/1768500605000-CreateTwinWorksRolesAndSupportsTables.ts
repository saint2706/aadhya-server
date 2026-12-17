import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateTwinWorksRolesAndSupportsTables1768500605000 implements MigrationInterface {
  name = 'CreateTwinWorksRolesAndSupportsTables1768500605000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "roles" (
        "id" varchar(32) NOT NULL,
        "name" varchar(255) NOT NULL,
        "family" varchar(255) NOT NULL,
        "stream" varchar(128) NOT NULL,
        "demand" jsonb NOT NULL,
        "physicalMinimums" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "source" varchar(128),
        "tagging" varchar(64),
        "legalConditions" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_roles_id" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "supports" (
        "id" varchar(64) NOT NULL,
        "label" varchar(255) NOT NULL,
        "what" text NOT NULL,
        "helps" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "physicalHelps" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "source" varchar(128),
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_supports_id" PRIMARY KEY ("id")
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "supports"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "roles"`);
  }
}
