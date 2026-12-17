import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateSettingsTable1768500600000 implements MigrationInterface {
  name = 'CreateSettingsTable1768500600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "settings" (
        "key" varchar(128) NOT NULL,
        "value" jsonb NOT NULL,
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedBy" uuid,
        "effectiveFrom" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_settings_key" PRIMARY KEY ("key")
      )`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "settings"`);
  }
}
