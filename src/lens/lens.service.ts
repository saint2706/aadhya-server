import { Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { normalizeUserRole } from '../access/access.constants';
import { filterActiveActivitiesForVersion } from '../activities/active-activities.helper';
import {
  INTELLIGENCE_KEYS,
  INTELLIGENCE_KEY_TO_ACTIVITY_ATTRIBUTE,
  INTELLIGENCE_KEY_TO_LENS_DOMAIN,
  toLegacyIntelligenceKey,
  type IntelligenceKey,
  type LegacyIntelligenceKey,
  type LensDomainCode,
} from '../constants/intelligence.constants';
import { Activity } from '../entities/activity.entity';
import { Assessment } from '../entities/assessment.entity';
import { Intelligence } from '../entities/intelligence.entity';
import { Response } from '../entities/response.entity';
import {
  BAND_METADATA,
  getBand,
  isReCheckDue,
  type ScoringBand,
  type ScoringModel,
} from '../scoring';
import { SettingsService } from '../settings/settings.service';
import { LENS_ASSESSMENT_CODE } from './lens.constants';

export interface LensDomainReportEntry {
  key: IntelligenceKey;
  legacyKey: LegacyIntelligenceKey;
  domainCode: LensDomainCode;
  score: number | null;
  clearCount12m: number;
  lastEvidenceAt: string | null;
  band: ScoringBand | null;
  bandLabel: string | null;
  guidance: string | null;
  reCheckDue: boolean;
}

export interface LensReportResponse {
  personId: string;
  assessmentId: string;
  assessmentCode: string;
  instrumentVersion: number | null;
  scoringModel: ScoringModel;
  answeredCount: number;
  totalActiveStatements: number;
  isComplete: boolean;
  domains: LensDomainReportEntry[];
}

export interface LensResultEntry {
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

export interface LensResultsResponse {
  personId: string;
  scoringModel: ScoringModel;
  results: LensResultEntry[];
}

@Injectable()
export class LensService {
  constructor(
    @InjectRepository(Assessment)
    private readonly assessmentRepository: Repository<Assessment>,
    @InjectRepository(Activity)
    private readonly activityRepository: Repository<Activity>,
    @InjectRepository(Response)
    private readonly responseRepository: Repository<Response>,
    @InjectRepository(Intelligence)
    private readonly intelligenceRepository: Repository<Intelligence>,
    private readonly settingsService: SettingsService,
  ) {}

  async getActiveQuestions(): Promise<{
    assessment: Assessment;
    activities: Activity[];
  }> {
    const assessment = await this.assessmentRepository.findOne({
      where: { code: LENS_ASSESSMENT_CODE },
    });

    if (!assessment) {
      throw new NotFoundException(`Lens assessment ${LENS_ASSESSMENT_CODE} not found`);
    }

    const rawActivities = await this.activityRepository.find({
      where: { assessmentId: assessment.id, isActive: true },
    });
    const activities = filterActiveActivitiesForVersion(rawActivities, assessment.activeVersion);

    return { assessment, activities };
  }

  async getReport(
    personId: string,
    options?: { viewerRole?: string; now?: Date },
  ): Promise<LensReportResponse> {
    const { assessment, activities: activeActivities } = await this.getActiveQuestions();
    const scoringSettings = await this.settingsService.getScoringSettings();
    const requireAll64 = await this.settingsService.get('lens.requireAll64');
    const now = options?.now ?? new Date();

    const activeIds = activeActivities.map((a) => a.id);
    const responses =
      activeIds.length > 0
        ? await this.responseRepository.find({
            where: {
              personId,
              activityId: In(activeIds),
              kind: 'ANSWER',
            },
          })
        : [];

    const answeredIds = new Set<string>(
      responses.map((r) => r.activityId).filter((id): id is string => Boolean(id)),
    );
    const answeredCount = answeredIds.size;
    const totalActiveStatements = activeActivities.length;
    const isComplete = totalActiveStatements > 0 && answeredCount >= totalActiveStatements;

    // Spec 1.5 & B3: In LEGACY_SUM mode, enforce all-64 completion when lens.requireAll64 is true
    if (scoringSettings.model === 'LEGACY_SUM' && requireAll64 && !isComplete) {
      throw new UnprocessableEntityException({
        message: `All ${totalActiveStatements} active Lens statements must be answered before generating a report`,
        answeredCount,
        requiredCount: totalActiveStatements,
        missingCount: Math.max(0, totalActiveStatements - answeredCount),
      });
    }

    const intelligence = await this.intelligenceRepository.findOne({
      where: { personId },
    });

    const isUrfAdmin = normalizeUserRole(options?.viewerRole) === 'URF_ADMIN';
    const domains: LensDomainReportEntry[] = INTELLIGENCE_KEYS.map((key) => {
      const legacyKey = toLegacyIntelligenceKey(key);
      const attrKey = INTELLIGENCE_KEY_TO_ACTIVITY_ATTRIBUTE[key];
      const domainCode = INTELLIGENCE_KEY_TO_LENS_DOMAIN[key];

      if (scoringSettings.model === 'EVIDENCE_STEP') {
        const metaEntry = intelligence?.meta?.[legacyKey];
        const rawScore =
          intelligence?.data?.[legacyKey] !== undefined
            ? Number(intelligence.data[legacyKey])
            : scoringSettings.start;
        const clearCount12m = metaEntry?.clearCount12m ?? 0;
        const lastEvidenceAt = metaEntry?.lastEvidenceAt ?? null;
        const band = metaEntry?.band ?? getBand(rawScore, clearCount12m, scoringSettings);
        const reCheckDue =
          metaEntry?.reCheckDue ?? isReCheckDue(lastEvidenceAt, now, scoringSettings);
        const bandInfo = BAND_METADATA[band];

        // Spec 1.4 & 1.5: Under Research hides raw score from non-URF admins
        const visibleScore = band === 'UNDER_RESEARCH' && !isUrfAdmin ? null : rawScore;

        return {
          key,
          legacyKey,
          domainCode,
          score: visibleScore,
          clearCount12m,
          lastEvidenceAt,
          band,
          bandLabel: bandInfo.label,
          guidance: bandInfo.guidance,
          reCheckDue,
        };
      }

      // LEGACY_SUM mode
      const legacyScore =
        intelligence?.data?.[legacyKey] ?? intelligence?.data?.[attrKey] ?? scoringSettings.start;

      return {
        key,
        legacyKey,
        domainCode,
        score: Number(legacyScore),
        clearCount12m: 0,
        lastEvidenceAt: null,
        band: null,
        bandLabel: null,
        guidance: null,
        reCheckDue: false,
      };
    });

    return {
      personId,
      assessmentId: assessment.id,
      assessmentCode: assessment.code ?? LENS_ASSESSMENT_CODE,
      instrumentVersion: assessment.activeVersion,
      scoringModel: scoringSettings.model,
      answeredCount,
      totalActiveStatements,
      isComplete,
      domains,
    };
  }

  /**
   * E3: Read Lens results per intelligence: { band, top3, reCheckDue }.
   * Numeric score is returned ONLY to URF_ADMIN; UNDER_RESEARCH rows never show a number to non-admins.
   */
  async getResults(
    personId: string,
    options?: { viewerRole?: string; now?: Date },
  ): Promise<LensResultsResponse> {
    const scoringSettings = await this.settingsService.getScoringSettings();
    const now = options?.now ?? new Date();
    const isUrfAdmin = normalizeUserRole(options?.viewerRole) === 'URF_ADMIN';

    const intelligence = await this.intelligenceRepository.findOne({
      where: { personId },
    });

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

    // Rank non-UNDER_RESEARCH intelligences by descending score to flag top 3 strengths
    const top3Keys = new Set(
      computed
        .filter((entry) => entry.band !== 'UNDER_RESEARCH')
        .sort((a, b) => b.rawScore - a.rawScore || a.index - b.index)
        .slice(0, 3)
        .map((entry) => entry.key),
    );

    const results: LensResultEntry[] = computed.map((entry) => {
      const base: LensResultEntry = {
        key: entry.key,
        legacyKey: entry.legacyKey,
        domainCode: entry.domainCode,
        band: entry.band,
        bandLabel: entry.bandLabel,
        guidance: entry.guidance,
        top3: top3Keys.has(entry.key),
        reCheckDue: entry.reCheckDue,
      };

      if (isUrfAdmin) {
        base.score = entry.rawScore;
        base.clearCount12m = entry.clearCount12m;
        base.lastEvidenceAt = entry.lastEvidenceAt;
      }

      return base;
    });

    return {
      personId,
      scoringModel: scoringSettings.model,
      results,
    };
  }
}
