import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Intelligence } from '../entities/intelligence.entity';
import { Person } from '../entities/person.entity';
import { Physical } from '../entities/physical.entity';
import { Response } from '../entities/response.entity';
import { Visit } from '../entities/visit.entity';
import { SettingsModule } from '../settings/settings.module';
import { ScoringController } from './scoring.controller';
import { ScoringRecomputeService } from './scoring-recompute.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Person, Response, Visit, Intelligence, Physical]),
    SettingsModule,
  ],
  controllers: [ScoringController],
  providers: [ScoringRecomputeService],
  exports: [ScoringRecomputeService],
})
export class ScoringModule {}
