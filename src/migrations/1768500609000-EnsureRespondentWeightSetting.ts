import { MigrationInterface, QueryRunner } from 'typeorm';
import { DEFAULT_SCORING_SETTINGS, MIN_RESPONDENT_WEIGHT } from '../scoring';

const ROLES = ['TEACHER', 'PARENT', 'FACILITATOR', 'STUDENT'] as const;

export class EnsureRespondentWeightSetting1768500609000 implements MigrationInterface {
  name = 'EnsureRespondentWeightSetting1768500609000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `INSERT INTO "settings" ("key", "value")
       VALUES ($1, $2::jsonb)
       ON CONFLICT ("key") DO NOTHING`,
      ['scoring.respondentWeight', JSON.stringify(DEFAULT_SCORING_SETTINGS.respondentWeight)],
    );

    // Normalize any pre-existing row written under the old [0, 1] rule so every role is >= 0.1
    const rows = (await queryRunner.query(
      `SELECT "value" FROM "settings" WHERE "key" = $1`,
      ['scoring.respondentWeight'],
    )) as Array<{ value: Record<string, unknown> }>;

    if (rows.length > 0 && rows[0].value && typeof rows[0].value === 'object') {
      const current = { ...rows[0].value };
      let changed = false;
      for (const role of ROLES) {
        const raw = current[role];
        const num = typeof raw === 'number' && Number.isFinite(raw) ? raw : 1;
        if (num < MIN_RESPONDENT_WEIGHT) {
          current[role] = MIN_RESPONDENT_WEIGHT;
          changed = true;
        } else if (raw !== num) {
          current[role] = num;
          changed = true;
        }
      }
      if (changed) {
        await queryRunner.query(
          `UPDATE "settings" SET "value" = $1::jsonb, "updatedAt" = now() WHERE "key" = $2`,
          [JSON.stringify(current), 'scoring.respondentWeight'],
        );
      }
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Clamp any role weight > 1 back to 1 for rollback compatibility with older [0, 1] validators
    const rows = (await queryRunner.query(
      `SELECT "value" FROM "settings" WHERE "key" = $1`,
      ['scoring.respondentWeight'],
    )) as Array<{ value: Record<string, unknown> }>;

    if (rows.length > 0 && rows[0].value && typeof rows[0].value === 'object') {
      const current = { ...rows[0].value };
      let changed = false;
      for (const role of ROLES) {
        const raw = current[role];
        if (typeof raw === 'number' && Number.isFinite(raw) && raw > 1) {
          current[role] = 1;
          changed = true;
        }
      }
      if (changed) {
        await queryRunner.query(
          `UPDATE "settings" SET "value" = $1::jsonb, "updatedAt" = now() WHERE "key" = $2`,
          [JSON.stringify(current), 'scoring.respondentWeight'],
        );
      }
    }
  }
}
