import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { normalizeUserRole } from '../access/access.constants';
import {
  INTELLIGENCE_KEYS,
  INTELLIGENCE_KEY_TO_ACTIVITY_ATTRIBUTE,
  INTELLIGENCE_KEY_TO_LENS_DOMAIN,
  toLegacyIntelligenceKey,
  type IntelligenceKey,
  type LegacyIntelligenceKey,
  type LensDomainCode,
} from '../constants/intelligence.constants';
import { PHYSICAL_ATTRIBUTES, type PhysicalAttributeKey } from '../constants/physical.constants';
import { Intelligence } from '../entities/intelligence.entity';
import { Person } from '../entities/person.entity';
import { Physical } from '../entities/physical.entity';
import {
  BAND_METADATA,
  getBand,
  isReCheckDue,
  type ScoringBand,
  type ScoringModel,
} from '../scoring';
import { SettingsService } from '../settings/settings.service';

export interface LivingPlanIntelligenceEntry {
  key: IntelligenceKey;
  legacyKey: LegacyIntelligenceKey;
  domainCode: LensDomainCode;
  band: ScoringBand;
  bandLabel: string;
  guidance: string;
  top3: boolean;
  reCheckDue: boolean;
  score?: number;
  clearCount12m?: number;
  lastEvidenceAt?: string | null;
}

export interface LivingPlanPhysicalEntry {
  attribute: PhysicalAttributeKey;
  status: 'AVAILABLE' | 'UNDER_RESEARCH';
  value?: number | null;
}

export interface LivingPlanResponse {
  personId: string;
  personName: string;
  readOnly: true;
  scoringModel: ScoringModel;
  intelligences: LivingPlanIntelligenceEntry[];
  topStrengths: Array<{
    key: IntelligenceKey;
    domainCode: LensDomainCode;
    band: ScoringBand;
    bandLabel: string;
    guidance: string;
  }>;
  reCheckNeeded: IntelligenceKey[];
  physical: LivingPlanPhysicalEntry[];
}

@Injectable()
export class PlanService {
  constructor(
    @InjectRepository(Person)
    private readonly personRepository: Repository<Person>,
    @InjectRepository(Intelligence)
    private readonly intelligenceRepository: Repository<Intelligence>,
    @InjectRepository(Physical)
    private readonly physicalRepository: Repository<Physical>,
    private readonly settingsService: SettingsService,
  ) {}

  async getLivingPlan(
    personId: string,
    options?: { viewerRole?: string; now?: Date },
  ): Promise<LivingPlanResponse> {
    const person = await this.personRepository.findOne({
      where: { id: personId, deletedAt: IsNull() },
    });
    if (!person) {
      throw new NotFoundException(`Person with ID ${personId} not found`);
    }

    const scoringSettings = await this.settingsService.getScoringSettings();
    const now = options?.now ?? new Date();
    const normalizedRole = normalizeUserRole(options?.viewerRole);
    const isUrfAdmin = normalizedRole === 'URF_ADMIN';

    const [intelligence, physical] = await Promise.all([
      this.intelligenceRepository.findOne({ where: { personId } }),
      this.physicalRepository.findOne({ where: { personId } }),
    ]);

    const computed = INTELLIGENCE_KEYS.map((key, index) => {
      const legacyKey = toLegacyIntelligenceKey(key);
      const attrKey = INTELLIGENCE_KEY_TO_ACTIVITY_ATTRIBUTE[key];
      const domainCode = INTELLIGENCE_KEY_TO_LENS_DOMAIN[key];
      const metaEntry = intelligence?.meta?.[legacyKey];
      const rawScore = Number(
        intelligence?.data?.[legacyKey] ?? intelligence?.data?.[attrKey] ?? scoringSettings.start,
      );
      const clearCount12m = metaEntry?.clearCount12m ?? 0;
      const lastEvidenceAt = metaEntry?.lastEvidenceAt ?? null;
      const band: ScoringBand =
        metaEntry?.band ?? getBand(rawScore, clearCount12m, scoringSettings);
      const reCheckDue =
        metaEntry?.reCheckDue ?? isReCheckDue(lastEvidenceAt, now, scoringSettings);
      const bandInfo = BAND_METADATA[band];

      return {
        index,
        key,
        legacyKey,
        domainCode,
        rawScore,
        clearCount12m,
        lastEvidenceAt,
        band,
        bandLabel: bandInfo.label,
        guidance: bandInfo.guidance,
        reCheckDue,
      };
    });

    const top3Keys = new Set(
      computed
        .filter((entry) => entry.band !== 'UNDER_RESEARCH')
        .sort((a, b) => b.rawScore - a.rawScore || a.index - b.index)
        .slice(0, 3)
        .map((entry) => entry.key),
    );

    const intelligences: LivingPlanIntelligenceEntry[] = computed.map((entry) => {
      const item: LivingPlanIntelligenceEntry = {
        key: entry.key,
        legacyKey: entry.legacyKey,
        domainCode: entry.domainCode,
        band: entry.band,
        bandLabel: entry.bandLabel,
        guidance: entry.guidance,
        top3: top3Keys.has(entry.key),
        reCheckDue: entry.reCheckDue,
      };

      // Only URF_ADMIN sees numeric scores; PARENT and other non-admins receive bands and guidance only
      if (isUrfAdmin) {
        item.score = entry.rawScore;
        item.clearCount12m = entry.clearCount12m;
        item.lastEvidenceAt = entry.lastEvidenceAt;
      }

      return item;
    });

    const topStrengths = intelligences
      .filter((i) => i.top3)
      .map((i) => ({
        key: i.key,
        domainCode: i.domainCode,
        band: i.band,
        bandLabel: i.bandLabel,
        guidance: i.guidance,
      }));

    const reCheckNeeded = intelligences.filter((i) => i.reCheckDue).map((i) => i.key);

    const physicalEntries: LivingPlanPhysicalEntry[] = PHYSICAL_ATTRIBUTES.map((attr) => {
      const raw = physical?.data?.[attr];
      const hasVal = raw !== undefined && raw !== null && Number.isFinite(Number(raw));
      const entry: LivingPlanPhysicalEntry = {
        attribute: attr,
        status: hasVal ? 'AVAILABLE' : 'UNDER_RESEARCH',
      };
      if (isUrfAdmin) {
        entry.value = hasVal ? Number(raw) : null;
      }
      return entry;
    });

    return {
      personId: person.id,
      personName: person.name,
      readOnly: true,
      scoringModel: scoringSettings.model,
      intelligences,
      topStrengths,
      reCheckNeeded,
      physical: physicalEntries,
    };
  }
}
