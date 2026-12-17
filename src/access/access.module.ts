import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LinkTypePermission } from '../entities/link-type-permission.entity';
import { Person } from '../entities/person.entity';
import { Relationships } from '../entities/relationships.entity';
import { RolePermission } from '../entities/role-permission.entity';
import { ProjectOModule } from '../project-o/project-o.module';
import { AccessController } from './access.controller';
import { AccessService } from './access.service';
import { PermissionsGuard } from './permissions.guard';

@Global()
@Module({
  imports: [
    TypeOrmModule.forFeature([RolePermission, LinkTypePermission, Relationships, Person]),
    ProjectOModule,
  ],
  controllers: [AccessController],
  providers: [AccessService, PermissionsGuard],
  exports: [AccessService, PermissionsGuard],
})
export class AccessModule {}
