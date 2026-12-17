import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ResponsesController } from './responses.controller';
import { ResponsesService } from './responses.service';
import { Response } from '../entities/response.entity';
import { Intelligence } from '../entities/intelligence.entity';
import { Physical } from '../entities/physical.entity';
import { Activity } from '../entities/activity.entity';
import { Assessment } from '../entities/assessment.entity';
import { Visit } from '../entities/visit.entity';
import { Person } from '../entities/person.entity';
import { SettingsModule } from '../settings/settings.module';
import { ProjectOModule } from '../project-o/project-o.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Response,
      Intelligence,
      Physical,
      Activity,
      Assessment,
      Visit,
      Person,
    ]),
    SettingsModule,
    ProjectOModule,
  ],
  controllers: [ResponsesController],
  providers: [ResponsesService],
  exports: [ResponsesService],
})
export class ResponsesModule {}
