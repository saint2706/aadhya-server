import type { IntelligenceKey } from '../../constants/intelligence.constants';
import type { PhysicalAttributeKey } from '../../constants/physical.constants';

export type IntelligenceProfile = Record<IntelligenceKey, number>;

export type PhysicalProfile = Partial<Record<PhysicalAttributeKey, number | null>>;

export interface TwinWorksRoleDefinition {
  id: string;
  name: string;
  family: string;
  stream: string;
  demand: Record<IntelligenceKey, number>;
  physicalMinimums?: Partial<Record<string, number>> | null;
  colourVisionCheck?: boolean;
  source?: string | null;
  tagging?: string | null;
  legalConditions?: string[];
}

export interface TwinWorksSupportDefinition {
  id: string;
  label: string;
  what: string;
  helps: Partial<Record<IntelligenceKey, number>>;
  physicalHelps?: Partial<Record<string, number>> | null;
  source?: string | null;
}

export interface IntelligenceLine {
  k: IntelligenceKey;
  demand: number;
  student: number;
  gap: number;
  closed: number;
  left: number;
  closedBy: string[];
}

export interface IntelligenceMatchResult {
  rows: IntelligenceLine[];
  match: number;
  matchNoSupports: number;
}

export type PhysicalLineStatus = 'OK' | 'WORKPLACE_CHANGE_NEEDED' | 'UNDER_RESEARCH';

export type PhysicalReading = 'OK' | 'WORKPLACE_CHANGE_NEEDED' | 'UNDER_RESEARCH';

export interface PhysicalLine {
  attr: PhysicalAttributeKey;
  min: number;
  value: number | null;
  gap: number | null;
  closed: number | null;
  left: number | null;
  status: PhysicalLineStatus;
  closedBy: string[];
  couldAlsoTry: string[];
}

export interface PhysicalSuggestion {
  attr: PhysicalAttributeKey;
  left: number;
  couldAlsoTry: string[];
}

export interface WorkplaceAction {
  action: string;
  reason: string;
  draft: boolean;
  openPoint: boolean;
}

export interface RequiredSupportLine {
  support: string;
  reason: string;
}

export interface PlacementCheckLine {
  check: string;
  reason: string;
  blocking: false;
}

export interface PhysicalCheckResult {
  lines: PhysicalLine[];
  physicalReading: PhysicalReading;
  physicalSuggestions: PhysicalSuggestion[];
  requiredSupports: RequiredSupportLine[];
  checkLines: PlacementCheckLine[];
  workplaceActions: WorkplaceAction[];
  hasRemainingPhysicalGap: boolean;
}

export interface IntelligenceOverrideEntry {
  value: number;
  confirmed?: boolean;
  forTalentBridge?: boolean;
  status?: 'PENDING' | 'APPLIED' | 'CONFIRM_NEEDED' | 'REJECTED';
}

export interface RehearseResult {
  match: number;
  matchNoSupports: number;
  intelligenceReading: string;
  intelligenceLines: IntelligenceLine[];
  physical: PhysicalLine[];
  physicalReading: PhysicalReading;
  physicalSuggestions: PhysicalSuggestion[];
  requiredSupports: RequiredSupportLine[];
  checkLines: PlacementCheckLine[];
  workplaceActions: WorkplaceAction[];
  readingText: string;
  draft: true;
}
