import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddProjectOStubAndSampleMetadataColumns1768500606000 implements MigrationInterface {
  name = 'AddProjectOStubAndSampleMetadataColumns1768500606000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "responses" ADD COLUMN IF NOT EXISTS "idStub" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(`ALTER TABLE "person" ADD COLUMN IF NOT EXISTS "metadata" jsonb`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "person" DROP COLUMN IF EXISTS "metadata"`);
    await queryRunner.query(`ALTER TABLE "responses" DROP COLUMN IF EXISTS "idStub"`);
  }
}
