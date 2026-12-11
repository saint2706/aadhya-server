// Builds a TwinContext from URF's seed object. The caller reads the seed (file, DB or API).
import type { TwinContext, ModelSettings } from './types';
import { REFERENCE_SETTINGS } from './trajectory';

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
