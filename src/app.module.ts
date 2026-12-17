import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import typeORM from './typeorm.config';
import { AppService } from './app.service';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { APP_FILTER, APP_INTERCEPTOR, APP_GUARD } from '@nestjs/core';
import { ResponseInterceptor } from './common/interceptors/response.interceptor';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter';
import { PersonModule } from './person/person.module';
import { ActivitiesModule } from './activities/activities.module';
import { AssessmentsModule } from './assessments/assessments.module';
import { AuthModule } from './auth/auth.module';
import { ResponsesModule } from './responses/responses.module';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { TrajectoryModule } from './trajectory/trajectory.module';
import { SessionsModule } from './trajectory/sessions/sessions.module';
import { SettingsModule } from './settings/settings.module';
import { LensModule } from './lens/lens.module';
import { ScoringModule } from './scoring/scoring.module';
import { ProjectOModule } from './project-o/project-o.module';
import { TwinWorksModule } from './twinworks/twinworks.module';
import { AccessModule } from './access/access.module';
import { OverridesModule } from './overrides/overrides.module';
import { PlanModule } from './plan/plan.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [typeORM],
    }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (ConfigService: ConfigService) => ConfigService.get('typeorm') as any,
    }),
    AuthModule,
    PersonModule,
    ActivitiesModule,
    AssessmentsModule,
    ResponsesModule,
    TrajectoryModule,
    SessionsModule,
    SettingsModule,
    LensModule,
    ScoringModule,
    ProjectOModule,
    TwinWorksModule,
    AccessModule,
    OverridesModule,
    PlanModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_GUARD, // Global JWT authentication guard
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_INTERCEPTOR, // Tells Nest to apply globally
      useClass: ResponseInterceptor, // interceptor logic
    },
    {
      provide: APP_FILTER, // Global exception handler
      useClass: GlobalExceptionFilter, // filter logic
    },
  ],
})
export class AppModule {}
