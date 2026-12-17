import 'reflect-metadata';
import { DataSource, type DataSourceOptions } from 'typeorm';
import { typeormConfig } from '../typeorm.config';
import { Role } from '../entities/role.entity';
import { Support } from '../entities/support.entity';
import { TwinWorksSeedService } from '../twinworks/twinworks-seed.service';

async function main(): Promise<void> {
  const dataSource = new DataSource({
    ...(typeormConfig as DataSourceOptions),
    entities: [Role, Support],
  });

  await dataSource.initialize();
  try {
    const seeder = new TwinWorksSeedService(dataSource);
    const result = await seeder.seedFromFiles();
    console.log(
      `TwinWorks seed complete: roles(created=${result.roles.created}, updated=${result.roles.updated}, unchanged=${result.roles.unchanged}, total=${result.roles.total}), ` +
        `supports(created=${result.supports.created}, updated=${result.supports.updated}, unchanged=${result.supports.unchanged}, total=${result.supports.total})`,
    );
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`TwinWorks seed failed: ${message}`);
  process.exit(1);
});
