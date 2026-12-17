import { getMatchReading, rehearseIntelligence } from './match';
import { evaluatePhysicalCheck, WORKPLACE_CHANGE_READING_TEXT } from './physical';
import type {
  IntelligenceProfile,
  RehearseResult,
  TwinWorksRoleDefinition,
  TwinWorksSupportDefinition,
} from './types';

/**
 * Pure placement rehearsal combining intelligence match (spec 3.1) and physical check (spec 3.5).
 * Intelligence match and its reading are never altered by the physical check.
 * When any physical attribute has left > 0 after supports, readingText becomes
 * "Not yet: workplace change needed" and the role stays listed.
 */
export function rehearsePlacement(
  intelligenceProfile: IntelligenceProfile,
  physicalProfile: Record<string, unknown> | null | undefined,
  role: TwinWorksRoleDefinition,
  supportIds: ReadonlyArray<string>,
  supportsById: Readonly<Record<string, TwinWorksSupportDefinition>>,
): RehearseResult {
  const intel = rehearseIntelligence(intelligenceProfile, role, supportIds, supportsById);
  const intelligenceReading = getMatchReading(intel.match);

  const phys = evaluatePhysicalCheck(
    physicalProfile,
    role.physicalMinimums ?? {},
    supportIds,
    supportsById,
    { colourVisionCheck: Boolean(role.colourVisionCheck) },
  );

  const readingText = phys.hasRemainingPhysicalGap
    ? WORKPLACE_CHANGE_READING_TEXT
    : intelligenceReading;

  return {
    match: intel.match,
    matchNoSupports: intel.matchNoSupports,
    intelligenceReading,
    intelligenceLines: intel.rows,
    physical: phys.lines,
    physicalReading: phys.physicalReading,
    physicalSuggestions: phys.physicalSuggestions,
    requiredSupports: phys.requiredSupports,
    checkLines: phys.checkLines,
    workplaceActions: phys.workplaceActions,
    readingText,
    draft: true,
  };
}
