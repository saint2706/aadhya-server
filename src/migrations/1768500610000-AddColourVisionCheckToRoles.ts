import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddColourVisionCheckToRoles1768500610000 implements MigrationInterface {
  name = 'AddColourVisionCheckToRoles1768500610000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "roles" ADD COLUMN IF NOT EXISTS "colourVisionCheck" boolean NOT NULL DEFAULT false`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "roles" DROP COLUMN IF EXISTS "colourVisionCheck"`);
  }
}
