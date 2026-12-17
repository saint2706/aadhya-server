import 'reflect-metadata';
import { DataSource, type DataSourceOptions } from 'typeorm';
import { typeormConfig } from '../typeorm.config';
import { Assessment } from '../entities/assessment.entity';
import { Activity } from '../entities/activity.entity';
import { LensSeedService } from '../lens/lens-seed.service';

async function main(): Promise<void> {
  const dataSource = new DataSource({
    ...(typeormConfig as DataSourceOptions),
    entities: [Assessment, Activity],
  });

  await dataSource.initialize();
  try {
    const seeder = new LensSeedService(dataSource);
    const result = await seeder.seedFromFile();
    console.log(
      `Lens seed complete (${result.assessmentCode}, activeVersion=${result.activeVersion}): ` +
        `created=${result.created}, updated=${result.updated}, deactivated=${result.deactivated}, unchanged=${result.unchanged}`,
    );
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Lens seed failed: ${message}`);
  process.exit(1);
});
