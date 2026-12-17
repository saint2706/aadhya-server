import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Intelligence } from '../../entities/intelligence.entity';
import { Person } from '../../entities/person.entity';
import { Response } from '../../entities/response.entity';
import { Visit } from '../../entities/visit.entity';
import { ScoringModule } from '../../scoring/scoring.module';
import { SettingsModule } from '../../settings/settings.module';
import { SessionsController } from './sessions.controller';
import { SessionsService } from './sessions.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Person, Visit, Response, Intelligence]),
    SettingsModule,
    ScoringModule,
  ],
  controllers: [SessionsController],
  providers: [SessionsService],
  exports: [SessionsService],
})
export class SessionsModule {}
