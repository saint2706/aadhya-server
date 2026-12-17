export const INTELLIGENCE_KEYS = [
  'spa',
  'kin',
  'log',
  'lin',
  'mus',
  'inter',
  'intra',
  'nat',
] as const;

export type IntelligenceKey = (typeof INTELLIGENCE_KEYS)[number];

export const LEGACY_INTELLIGENCE_KEYS = [
  'SPATIAL',
  'BODILY_KINESTHETIC',
  'LOGICAL_MATHEMATICAL',
  'LINGUISTIC',
  'MUSICAL',
  'INTERPERSONAL',
  'INTRAPERSONAL',
  'NATURALISTIC',
] as const;

export type LegacyIntelligenceKey = (typeof LEGACY_INTELLIGENCE_KEYS)[number];

export const LENS_DOMAIN_CODES = ['S', 'BK', 'LM', 'L', 'M', 'IP', 'IA', 'N'] as const;

export type LensDomainCode = (typeof LENS_DOMAIN_CODES)[number];

export const LEGACY_TO_INTELLIGENCE_KEY: Readonly<Record<LegacyIntelligenceKey, IntelligenceKey>> =
  Object.freeze({
    SPATIAL: 'spa',
    BODILY_KINESTHETIC: 'kin',
    LOGICAL_MATHEMATICAL: 'log',
    LINGUISTIC: 'lin',
    MUSICAL: 'mus',
    INTERPERSONAL: 'inter',
    INTRAPERSONAL: 'intra',
    NATURALISTIC: 'nat',
  });

export const INTELLIGENCE_KEY_TO_LEGACY: Readonly<Record<IntelligenceKey, LegacyIntelligenceKey>> =
  Object.freeze({
    spa: 'SPATIAL',
    kin: 'BODILY_KINESTHETIC',
    log: 'LOGICAL_MATHEMATICAL',
    lin: 'LINGUISTIC',
    mus: 'MUSICAL',
    inter: 'INTERPERSONAL',
    intra: 'INTRAPERSONAL',
    nat: 'NATURALISTIC',
  });

export const LENS_DOMAIN_TO_INTELLIGENCE_KEY: Readonly<Record<LensDomainCode, IntelligenceKey>> =
  Object.freeze({
    S: 'spa',
    BK: 'kin',
    LM: 'log',
    L: 'lin',
    M: 'mus',
    IP: 'inter',
    IA: 'intra',
    N: 'nat',
  });

export const INTELLIGENCE_KEY_TO_LENS_DOMAIN: Readonly<Record<IntelligenceKey, LensDomainCode>> =
  Object.freeze({
    spa: 'S',
    kin: 'BK',
    log: 'LM',
    lin: 'L',
    mus: 'M',
    inter: 'IP',
    intra: 'IA',
    nat: 'N',
  });

export const INTELLIGENCE_ATTRIBUTE_LABELS: Record<string, string> = {
  INTRAPERSONAL: 'Intrapersonal Intelligence',
  BODILY_KINESTHETIC: 'Bodily-Kinesthetic Intelligence',
  LOGICAL_MATHEMATICAL: 'Logical-Mathematical Intelligence',
  NATURALISTIC: 'Naturalistic Intelligence',
  INTERPERSONAL: 'Interpersonal Intelligence',
  LINGUISTIC: 'Linguistic Intelligence',
  MUSICAL: 'Musical Intelligence',
  SPATIAL: 'Spatial Intelligence',
};

export function toIntelligenceKey(key: string): IntelligenceKey | null {
  if ((INTELLIGENCE_KEYS as readonly string[]).includes(key)) {
    return key as IntelligenceKey;
  }
  if (key in LEGACY_TO_INTELLIGENCE_KEY) {
    return LEGACY_TO_INTELLIGENCE_KEY[key as LegacyIntelligenceKey];
  }
  if (key in LENS_DOMAIN_TO_INTELLIGENCE_KEY) {
    return LENS_DOMAIN_TO_INTELLIGENCE_KEY[key as LensDomainCode];
  }
  return null;
}

export function toLegacyIntelligenceKey(key: IntelligenceKey): LegacyIntelligenceKey {
  return INTELLIGENCE_KEY_TO_LEGACY[key];
}

export function lensDomainToIntelligenceKey(code: LensDomainCode): IntelligenceKey {
  return LENS_DOMAIN_TO_INTELLIGENCE_KEY[code];
}
