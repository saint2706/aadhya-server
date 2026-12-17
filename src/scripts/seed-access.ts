import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { AccessService } from '../access/access.service';

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(AppModule);
  try {
    const accessService = app.get(AccessService);
    const result = await accessService.seedDefaults();
    console.log(
      `Seeded access permissions: ${result.rolePermissions} role_permissions, ${result.linkTypePermissions} link_type_permissions (idempotent).`,
    );
  } finally {
    await app.close();
  }
}

bootstrap().catch((error) => {
  console.error('Failed to seed access permissions:', error);
  process.exit(1);
});
