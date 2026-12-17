import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Intelligence } from '../entities/intelligence.entity';
import { Person } from '../entities/person.entity';
import { Physical } from '../entities/physical.entity';
import { Role } from '../entities/role.entity';
import { Support } from '../entities/support.entity';
import { ProjectOModule } from '../project-o/project-o.module';
import { TwinWorksController } from './twinworks.controller';
import { TwinWorksSeedService } from './twinworks-seed.service';
import { TwinWorksService } from './twinworks.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Role, Support, Person, Intelligence, Physical]),
    ProjectOModule,
  ],
  controllers: [TwinWorksController],
  providers: [TwinWorksService, TwinWorksSeedService],
  exports: [TwinWorksService, TwinWorksSeedService],
})
export class TwinWorksModule {}
