import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import {
  INTELLIGENCE_KEYS,
  toIntelligenceKey,
  toLegacyIntelligenceKey,
  type IntelligenceKey,
} from '../../constants/intelligence.constants';
import { Intelligence } from '../../entities/intelligence.entity';
import { Person } from '../../entities/person.entity';
import { Response } from '../../entities/response.entity';
import { Visit } from '../../entities/visit.entity';
import {
  observationToEvent,
  type ObservationScore,
  type RespondentRole,
  type ScoreMetaMap,
  type ScoringModel,
} from '../../scoring';
import { ScoringRecomputeService } from '../../scoring/scoring-recompute.service';
import { SettingsService } from '../../settings/settings.service';
import { ProjectOStubGuardService } from '../../project-o/project-o-guard.service';
import type { Sessions } from '../engine/types';
import type { CreateSessionObservationDto } from './dto/create-session-observation.dto';
import {
  buildFairnessReport,
  type FairnessObservationRecord,
  type FairnessReport,
} from './fairness.helper';
import {
  formatSessionDateIsoDay,
  getDefaultTrajectorySessions,
  getSessionRoleWeights,
  parseSessionDateUtc,
} from './session-roles';

export interface RecordedSessionEventSummary {
  responseId: string;
  intelligence: IntelligenceKey;
  score: ObservationScore;
  roleWeight: number | null;
  target: number | null;
  strength: number;
  profileHidden: boolean;
}

export interface RecordSessionObservationResult {
  acknowledged?: boolean;
  visitId: string;
  personId: string;
  sessionDate: string;
  sessionCode: string;
  role: string;
  observerId: string;
  profileHidden: boolean;
  scoringModel: ScoringModel;
  scoresUpdated: boolean;
  message?: string;
  eventsRecorded: RecordedSessionEventSummary[];
  intelligence?: {
    data: Record<string, number>;
    meta: ScoreMetaMap;
  };
}

export interface RecordSessionObservationOptions {
  now?: Date;
  recordedBy?: string;
  delegatedObserver?: boolean;
  includeIntelligence?: boolean;
}

const VALID_INTELLIGENCE_KEY_SET: ReadonlySet<string> = new Set(INTELLIGENCE_KEYS);

@Injectable()
export class SessionsService {
  private readonly logger = new Logger(SessionsService.name);
  private readonly sessionsCatalog: Sessions;

  constructor(
    private readonly dataSource: DataSource,
    private readonly settingsService: SettingsService,
    private readonly scoringRecomputeService: ScoringRecomputeService,
    private readonly projectOGuard: ProjectOStubGuardService,
  ) {
    this.sessionsCatalog = getDefaultTrajectorySessions();
  }

  private async lockOrCreateIntelligence(
    manager: EntityManager,
    personId: string,
    startScore: number,
  ): Promise<Intelligence> {
    let record = await manager
      .createQueryBuilder(Intelligence, 'score')
      .setLock('pessimistic_write')
      .where('score.personId = :personId', { personId })
      .getOne();

    if (!record) {
      const initialData: Record<string, number> = {};
      for (const key of INTELLIGENCE_KEYS) {
        initialData[toLegacyIntelligenceKey(key)] = startScore;
      }
      await manager
        .createQueryBuilder()
        .insert()
        .into(Intelligence)
        .values({ personId, data: initialData as any, meta: {} })
        .orIgnore()
        .execute();

      record = await manager
        .createQueryBuilder(Intelligence, 'score')
        .setLock('pessimistic_write')
        .where('score.personId = :personId', { personId })
        .getOne();
    }

    if (!record) {
      throw new NotFoundException(
        `Could not load or create intelligence record for person ${personId}`,
      );
    }

    return record;
  }

  private validateAndExtractScores(
    rawScores: Record<string, unknown> | undefined | null,
  ): Array<{ intelligence: IntelligenceKey; score: ObservationScore }> {
    if (!rawScores || typeof rawScores !== 'object' || Array.isArray(rawScores)) {
      throw new BadRequestException(
        'scores must be an object mapping intelligence keys to 0-3 or null',
      );
    }

    for (const key of Object.keys(rawScores)) {
      if (!VALID_INTELLIGENCE_KEY_SET.has(key)) {
        throw new BadRequestException(`Unknown intelligence key in scores: "${key}"`);
      }
    }

    const entries: Array<{ intelligence: IntelligenceKey; score: ObservationScore }> = [];
    for (const key of INTELLIGENCE_KEYS) {
      const val = rawScores[key];
      if (val === undefined || val === null) {
        continue;
      }
      if (typeof val !== 'number' || !Number.isInteger(val) || val < 0 || val > 3) {
        throw new BadRequestException(
          `Score for "${key}" must be an integer between 0 and 3 or null`,
        );
      }
      entries.push({ intelligence: key, score: val as ObservationScore });
    }

    if (entries.length === 0) {
      throw new BadRequestException('scores must contain at least one non-null intelligence score');
    }

    return entries;
  }

  async recordObservation(
    dto: CreateSessionObservationDto,
    options?: RecordSessionObservationOptions,
  ): Promise<RecordSessionObservationResult> {
    if (!dto.observerId) {
      throw new BadRequestException('observerId is required');
    }
    const observerId = dto.observerId;

    let sessionDayUtc: Date;
    try {
      sessionDayUtc = parseSessionDateUtc(dto.sessionDate);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Invalid sessionDate';
      throw new BadRequestException(message);
    }

    const roleWeights = getSessionRoleWeights(this.sessionsCatalog, dto.sessionCode, dto.role);
    if (!roleWeights) {
      throw new BadRequestException(
        `Unknown session/role combination: "${dto.sessionCode}" / "${dto.role}"`,
      );
    }

    if (typeof dto.profileHidden !== 'boolean') {
      throw new BadRequestException('profileHidden must be a boolean');
    }

    const scoreEntries = this.validateAndExtractScores(
      dto.scores as unknown as Record<string, unknown>,
    );

    const now = options?.now ?? new Date();
    if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
      throw new BadRequestException('Invalid observation timestamp');
    }

    const settings = await this.settingsService.getScoringSettings();
    const respondentRole: RespondentRole | null = dto.respondentRole ?? null;
    const sessionDateIso = formatSessionDateIsoDay(sessionDayUtc);

    return this.dataSource.transaction(async (manager) => {
      const personRepo = manager.getRepository(Person);
      const visitRepo = manager.getRepository(Visit);
      const responseRepo = manager.getRepository(Response);

      const person = await personRepo.findOne({ where: { id: dto.personId } });
      if (!person) {
        throw new NotFoundException(`Person with ID ${dto.personId} not found`);
      }

      const stubGuard = await this.projectOGuard.checkAndGuard(person, 'MATCHING');

      // Under EVIDENCE_STEP, serialize per-person updates using SELECT ... FOR UPDATE on intelligence
      let lockedIntelligence: Intelligence | null = null;
      if (settings.model === 'EVIDENCE_STEP') {
        lockedIntelligence = await this.lockOrCreateIntelligence(
          manager,
          dto.personId,
          settings.start,
        );
      } else {
        lockedIntelligence = await manager
          .getRepository(Intelligence)
          .findOne({ where: { personId: dto.personId } });
      }

      // One visit per (personId, sessionDate, observerId) with source = SESSION.
      // An observer change on the same date creates a new visit.
      let visit = await visitRepo.findOne({
        where: {
          personId: dto.personId,
          source: 'SESSION',
          visitDate: sessionDayUtc,
          observerId,
        },
        order: { openedAt: 'DESC' },
      });

      if (!visit) {
        const startSnapshot: Record<string, number> = {};
        for (const key of INTELLIGENCE_KEYS) {
          const legacyKey = toLegacyIntelligenceKey(key);
          startSnapshot[key] = Number(lockedIntelligence?.data?.[legacyKey] ?? settings.start);
        }

        visit = visitRepo.create({
          personId: dto.personId,
          assessmentId: null,
          source: 'SESSION',
          visitDate: sessionDayUtc,
          openedAt: now,
          closedAt: null,
          scoreAtVisitStart: startSnapshot,
          instrumentVersion: null,
          respondentRoles: respondentRole ? [respondentRole] : [],
          observerId,
          sessionCode: dto.sessionCode,
          sessionRole: dto.role,
          idStub: stubGuard.idStub,
          consentStub: stubGuard.consentStub,
        });
        visit = await visitRepo.save(visit);
      } else if (respondentRole && !(visit.respondentRoles ?? []).includes(respondentRole)) {
        visit.respondentRoles = [...(visit.respondentRoles ?? []), respondentRole];
        await visitRepo.save(visit);
      }

      const existingVisitResponses = await responseRepo.find({
        where: { visitId: visit.id, personId: dto.personId, source: 'SESSION', kind: 'ANSWER' },
      });

      const previousScoresByKey: Record<string, number> = {};
      for (const key of INTELLIGENCE_KEYS) {
        const legacyKey = toLegacyIntelligenceKey(key);
        previousScoresByKey[key] = Number(lockedIntelligence?.data?.[legacyKey] ?? settings.start);
      }

      const savedResponses: Array<{
        response: Response;
        intelligence: IntelligenceKey;
        score: ObservationScore;
        roleWeight: number | null;
      }> = [];

      for (const { intelligence, score } of scoreEntries) {
        const roleWeight =
          roleWeights[intelligence] !== undefined ? Number(roleWeights[intelligence]) : null;
        const mappedEvent = observationToEvent(score, roleWeight, dto.profileHidden, {
          respondentRole: respondentRole ?? undefined,
          settings,
        });
        if (!mappedEvent) {
          continue;
        }

        const existingMatch = existingVisitResponses.find(
          (r) =>
            toIntelligenceKey(r.attribute ?? '') === intelligence &&
            r.metadata?.sessionCode === dto.sessionCode &&
            r.metadata?.role === dto.role,
        );

        const responseData = {
          score,
          intelligence,
          sessionCode: dto.sessionCode,
          role: dto.role,
          roleWeight,
        };
        const metadata = {
          sessionCode: dto.sessionCode,
          role: dto.role,
          roleWeight,
          observerScore: score,
          note: dto.note ?? null,
          answeredAt: sessionDayUtc.toISOString(),
          ...(options?.delegatedObserver
            ? { delegatedObserver: true, recordedBy: options.recordedBy ?? null }
            : {}),
        };

        let saved: Response;
        if (existingMatch) {
          existingMatch.respondentRole = respondentRole;
          existingMatch.target = mappedEvent.target;
          existingMatch.strength = mappedEvent.strength;
          existingMatch.profileHidden = dto.profileHidden;
          existingMatch.observerId = observerId;
          existingMatch.idStub = stubGuard.idStub;
          existingMatch.consentStub = stubGuard.consentStub;
          existingMatch.answerCode = score;
          existingMatch.responseData = responseData;
          existingMatch.metadata = {
            ...(existingMatch.metadata ?? {}),
            ...metadata,
            updated: true,
          };
          existingMatch.updatedAt = now;
          saved = await responseRepo.save(existingMatch);
        } else {
          const created = responseRepo.create({
            personId: dto.personId,
            activityId: null,
            visitId: visit.id,
            domain: 'intelligence',
            attribute: intelligence,
            respondentRole,
            target: mappedEvent.target,
            strength: mappedEvent.strength,
            source: 'SESSION',
            profileHidden: dto.profileHidden,
            observerId,
            imported: false,
            idStub: stubGuard.idStub,
            consentStub: stubGuard.consentStub,
            kind: 'ANSWER',
            answerCode: score,
            activityVersion: null,
            responseData,
            metadata,
            createdAt: now,
            updatedAt: now,
          });
          saved = await responseRepo.save(created);
        }

        savedResponses.push({ response: saved, intelligence, score, roleWeight });
      }

      const eventsRecorded: RecordedSessionEventSummary[] = savedResponses.map(
        ({ response, intelligence, score, roleWeight }) => ({
          responseId: response.id,
          intelligence,
          score,
          roleWeight,
          target: response.target ?? null,
          strength: Number(response.strength ?? 0),
          profileHidden: Boolean(response.profileHidden),
        }),
      );

      if (options?.delegatedObserver) {
        this.logger.warn(
          'URF_ADMIN recorded session observation on behalf of another observer (audited)',
        );
      }

      if (settings.model !== 'EVIDENCE_STEP') {
        return {
          acknowledged: true,
          visitId: visit.id,
          personId: dto.personId,
          sessionDate: sessionDateIso,
          sessionCode: dto.sessionCode,
          role: dto.role,
          observerId,
          profileHidden: dto.profileHidden,
          scoringModel: settings.model,
          scoresUpdated: false,
          message:
            'Evidence rows stored; intelligence scores were not updated because scoring.model is LEGACY_SUM.',
          eventsRecorded,
        };
      }

      const recomputed = await this.scoringRecomputeService.recomputeIntelligenceInTransaction(
        manager,
        dto.personId,
        settings,
        now,
      );

      for (const { response, intelligence } of savedResponses) {
        const legacyKey = toLegacyIntelligenceKey(intelligence);
        const prev = previousScoresByKey[intelligence];
        const next = Number(recomputed.data[legacyKey] ?? prev);
        response.previousScore = prev;
        response.newScore = next;
        response.scoreChange = next - prev;
        await responseRepo.save(response);
      }

      const includeIntelligence = options?.includeIntelligence !== false;

      return {
        acknowledged: true,
        visitId: visit.id,
        personId: dto.personId,
        sessionDate: sessionDateIso,
        sessionCode: dto.sessionCode,
        role: dto.role,
        observerId,
        profileHidden: dto.profileHidden,
        scoringModel: 'EVIDENCE_STEP',
        scoresUpdated: true,
        eventsRecorded,
        ...(includeIntelligence ? { intelligence: recomputed } : {}),
      };
    });
  }

  async getFairnessReport(options?: { smallGroupMin?: number }): Promise<FairnessReport> {
    const responseRepo = this.dataSource.getRepository(Response);
    const responses = await responseRepo.find({
      where: { source: 'SESSION', kind: 'ANSWER' },
      relations: ['person'],
    });

    const records: FairnessObservationRecord[] = [];
    for (const response of responses) {
      const intelligence = toIntelligenceKey(
        response.attribute ?? response.responseData?.intelligence ?? '',
      );
      if (!intelligence) {
        continue;
      }

      const rawScore = response.answerCode ?? response.responseData?.score;
      if (rawScore === null || rawScore === undefined) {
        continue;
      }
      const score = Number(rawScore);
      if (!Number.isFinite(score) || score < 0 || score > 3) {
        continue;
      }

      records.push({
        personId: response.personId,
        intelligence,
        score,
        shade: response.person?.shade ?? null,
        gender: response.person?.gender ?? null,
      });
    }

    return buildFairnessReport(records, options);
  }
}
