import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LensAssessment } from '../entities/lens-assessment.entity';
import { LensConsent } from '../entities/lens-consent.entity';
import { Person } from '../entities/person.entity';
import { LensAssessmentsService } from './lens-assessments.service';
import { LensController } from './lens.controller';
import { LensSeedService } from './lens-seed.service';
import { ProjectOService } from './project-o.service';
import { LensScoringService } from './scoring.service';

@Module({
  imports: [TypeOrmModule.forFeature([LensAssessment, LensConsent, Person])],
  controllers: [LensController],
  providers: [LensScoringService, ProjectOService, LensSeedService, LensAssessmentsService],
  exports: [LensScoringService, ProjectOService, LensSeedService, LensAssessmentsService],
})
export class LensModule {}
