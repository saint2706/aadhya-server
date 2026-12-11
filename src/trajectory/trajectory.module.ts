import { Module } from '@nestjs/common';
import { TrajectoryService } from './trajectory.service';

// Stage 1 engine only: no controller, entity or route yet.
@Module({
  providers: [TrajectoryService],
  exports: [TrajectoryService],
})
export class TrajectoryModule {}
