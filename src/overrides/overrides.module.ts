import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Intelligence } from '../entities/intelligence.entity';
import { OverrideRequest } from '../entities/override-request.entity';
import { Person } from '../entities/person.entity';
import { Response } from '../entities/response.entity';
import { ScoringModule } from '../scoring/scoring.module';
import { SettingsModule } from '../settings/settings.module';
import { OverridesController } from './overrides.controller';
import { OverridesService } from './overrides.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([OverrideRequest, Person, Intelligence, Response]),
    SettingsModule,
    ScoringModule,
  ],
  controllers: [OverridesController],
  providers: [OverridesService],
  exports: [OverridesService],
})
export class OverridesModule {}
