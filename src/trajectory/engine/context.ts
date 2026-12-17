// Builds a TwinContext from URF's seed object. The caller reads the seed (file, DB or API).
import { REFERENCE_SETTINGS, type TwinContext, type ModelSettings } from './types';

export function contextFromSeed(
  seed: any,
  settings: ModelSettings = REFERENCE_SETTINGS,
  year = 2026,
): TwinContext {
  return {
    sessions: seed.sessions,
    params: seed.parameters,
    settings,
    checklist: seed.checklist.items,
    year,
  };
}
