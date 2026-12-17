import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Activity } from '../entities/activity.entity';
import { Assessment } from '../entities/assessment.entity';
import { Intelligence } from '../entities/intelligence.entity';
import { Response } from '../entities/response.entity';
import { SettingsModule } from '../settings/settings.module';
import { LensController } from './lens.controller';
import { LensSeedService } from './lens-seed.service';
import { LensService } from './lens.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Assessment, Activity, Response, Intelligence]),
    SettingsModule,
  ],
  controllers: [LensController],
  providers: [LensSeedService, LensService],
  exports: [LensSeedService, LensService],
})
export class LensModule {}
