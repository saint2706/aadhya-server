import { MigrationInterface, QueryRunner } from 'typeorm';
import { DEFAULT_LENS_REQUIRE_ALL_64, DEFAULT_SCORING_SETTINGS } from '../scoring';

const DEFAULT_SETTINGS_SEED: ReadonlyArray<{ key: string; value: unknown }> = [
  { key: 'scoring.model', value: DEFAULT_SCORING_SETTINGS.model },
  { key: 'scoring.stepRate', value: DEFAULT_SCORING_SETTINGS.stepRate },
  { key: 'scoring.start', value: DEFAULT_SCORING_SETTINGS.start },
  { key: 'scoring.cap', value: DEFAULT_SCORING_SETTINGS.cap },
  { key: 'scoring.floor', value: DEFAULT_SCORING_SETTINGS.floor },
  { key: 'scoring.partialStrength', value: DEFAULT_SCORING_SETTINGS.partialStrength },
  { key: 'scoring.profileSeenMultiplier', value: DEFAULT_SCORING_SETTINGS.profileSeenMultiplier },
  { key: 'scoring.zeroScoreStrength', value: DEFAULT_SCORING_SETTINGS.zeroScoreStrength },
  { key: 'scoring.minClearForBand', value: DEFAULT_SCORING_SETTINGS.minClearForBand },
  { key: 'scoring.clearWindowDays', value: DEFAULT_SCORING_SETTINGS.clearWindowDays },
  { key: 'scoring.recheckAfterDays', value: DEFAULT_SCORING_SETTINGS.recheckAfterDays },
  { key: 'scoring.bands', value: DEFAULT_SCORING_SETTINGS.bands },
  { key: 'scoring.respondentWeight', value: DEFAULT_SCORING_SETTINGS.respondentWeight },
  { key: 'lens.requireAll64', value: DEFAULT_LENS_REQUIRE_ALL_64 },
];

export class SeedDefaultSettings1768500601000 implements MigrationInterface {
  name = 'SeedDefaultSettings1768500601000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const item of DEFAULT_SETTINGS_SEED) {
      await queryRunner.query(
        `INSERT INTO "settings" ("key", "value")
         VALUES ($1, $2::jsonb)
         ON CONFLICT ("key") DO NOTHING`,
        [item.key, JSON.stringify(item.value)],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const keys = DEFAULT_SETTINGS_SEED.map((item) => item.key);
    await queryRunner.query(`DELETE FROM "settings" WHERE "key" = ANY($1::varchar[])`, [keys]);
  }
}
