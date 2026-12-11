import { Injectable } from '@nestjs/common';
import * as engine from './engine/trajectory';
import { contextFromSeed } from './engine/context';

/**
 * Thin Nest wrapper around the pure Trajectory Stage 1 engine (sections 1 to 10).
 * It only calls the engine: no database, file or HTTP access. Callers pass the TwinContext
 * (built from URF's seed with contextFromSeed) on every call.
 */
@Injectable()
export class TrajectoryService {
  readonly contextFromSeed = contextFromSeed;
  readonly seedFromLensResult = engine.seedFromLensResult;
  readonly fit = engine.fit;
  readonly expected = engine.expected;
  readonly observedForRole = engine.observedForRole;
  readonly verdict = engine.verdict;
  readonly emerging = engine.emerging;
  readonly flags = engine.flags;
  readonly celebrations = engine.celebrations;
  readonly project = engine.project;
  readonly calibrate = engine.calibrate;
  readonly autoAssign = engine.autoAssign;
  readonly idIsValid = engine.idIsValid;
  readonly nepStage = engine.nepStage;
  readonly checklistFor = engine.checklistFor;
}
