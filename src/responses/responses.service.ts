import { Injectable, Logger, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, FindOptionsWhere, IsNull, Repository } from 'typeorm';
import { filterActiveActivitiesForVersion } from '../activities/active-activities.helper';
import {
  INTELLIGENCE_KEYS,
  toIntelligenceKey,
  toLegacyIntelligenceKey,
  type IntelligenceKey,
} from '../constants/intelligence.constants';
import {
  PHYSICAL_ATTRIBUTES,
  toPhysicalAttributeKey,
  type PhysicalAttributeKey,
} from '../constants/physical.constants';
import { Activity } from '../entities/activity.entity';
import { Assessment } from '../entities/assessment.entity';
import { Intelligence } from '../entities/intelligence.entity';
import { Person } from '../entities/person.entity';
import { Physical } from '../entities/physical.entity';
import { Response } from '../entities/response.entity';
import { Visit } from '../entities/visit.entity';
import { ProjectOStubGuardService } from '../project-o/project-o-guard.service';
import {
  applyBatch,
  countClearEventsInWindow,
  getBand,
  isReCheckDue,
  lensAnswerToEvent,
  type RespondentRole,
  type ScoreMetaMap,
  type ScoringEvent,
} from '../scoring';
import { SettingsService } from '../settings/settings.service';
import { CreateResponseDto } from './dto/create-response.dto';
import * as fs from 'fs';
import * as path from 'path';

export const VISIT_INACTIVITY_CLOSE_MS = 24 * 60 * 60 * 1000;

export interface SubmitAnswerOptions {
  respondentRole?: RespondentRole | null;
  observerId?: string | null;
  profileHidden?: boolean | null;
  recordedBy?: string | null;
  delegatedObserver?: boolean;
  now?: Date;
}

export interface SubmitAnswerResult {
  scores: Record<string, number>;
  domain: string;
  intelligences?: Record<string, number>;
  meta?: ScoreMetaMap | null;
  visitId?: string;
  visitClosed?: boolean;
  scoringModel?: 'LEGACY_SUM' | 'EVIDENCE_STEP';
}

// Types for JSON-based activities (legacy)
interface QuestionActivity {
  id: number;
  text: string;
  intelligenceDomain: string;
  domainDisplayName: string;
  options: Array<{
    value: number;
    label: string;
    emoji: string;
    scoreAdjustment: number;
  }>;
}

interface ActivitiesData {
  metadata: {
    title: string;
    description: string;
    version: string;
    totalQuestions: number;
    intelligenceDomains: string[];
  };
  scoring: {
    baseScore: number;
    scoreAdjustments: Record<string, number>;
    description: string;
  };
  answerOptions: Array<{
    value: number;
    label: string;
    emoji: string;
  }>;
  questions: QuestionActivity[];
}

// Attribute keys matching aadhya-web/src/constants/activity-constants.ts (LEGACY_SUM path)
const LEGACY_INTELLIGENCE_ATTRIBUTES = [
  'linguistic',
  'logical-mathematical',
  'spatial',
  'musical',
  'bodily-kinesthetic',
  'interpersonal',
  'intrapersonal',
  'naturalistic',
] as const;

function getResponseTimestamp(response: Response): Date {
  const answeredAt = response.metadata?.answeredAt;
  if (typeof answeredAt === 'string') {
    const parsed = new Date(answeredAt);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }
  if (response.updatedAt instanceof Date && !Number.isNaN(response.updatedAt.getTime())) {
    return response.updatedAt;
  }
  if (response.createdAt instanceof Date && !Number.isNaN(response.createdAt.getTime())) {
    return response.createdAt;
  }
  return new Date();
}

function getResponseEvidenceTimestamp(response: Response): Date {
  const answeredAt = response.metadata?.answeredAt;
  if (typeof answeredAt === 'string') {
    const parsed = new Date(answeredAt);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }
  if (
    response.visit?.visitDate instanceof Date &&
    !Number.isNaN(response.visit.visitDate.getTime())
  ) {
    return response.visit.visitDate;
  }
  return getResponseTimestamp(response);
}

function isPhysicalActivity(activity: Activity): boolean {
  if (activity.assessmentKind === 'PHYSICAL' || activity.assessmentKind === 'VISION') {
    return true;
  }
  return (activity.domain ?? '').toLowerCase() === 'physical';
}

function resolveKeyForResponse(
  response: Response,
  isPhysical: boolean,
): IntelligenceKey | PhysicalAttributeKey | null {
  if (isPhysical) {
    const responseIsPhysical =
      response.activity?.assessmentKind === 'PHYSICAL' ||
      response.activity?.assessmentKind === 'VISION' ||
      (response.domain ?? response.activity?.domain ?? '').toLowerCase() === 'physical';
    if (!responseIsPhysical) {
      return null;
    }
    return toPhysicalAttributeKey(response.attribute ?? response.activity?.attribute ?? '');
  }

  const responseIsPhysical =
    response.activity?.assessmentKind === 'PHYSICAL' ||
    response.activity?.assessmentKind === 'VISION' ||
    (response.domain ?? response.activity?.domain ?? '').toLowerCase() === 'physical';
  if (responseIsPhysical) {
    return null;
  }

  return toIntelligenceKey(
    response.activity?.intelligence ?? response.attribute ?? response.activity?.attribute ?? '',
  );
}

@Injectable()
export class ResponsesService {
  private readonly logger = new Logger(ResponsesService.name);
  private activitiesData: ActivitiesData;

  constructor(
    @InjectRepository(Response)
    private readonly responseRepository: Repository<Response>,
    @InjectRepository(Intelligence)
    private readonly intelligenceRepository: Repository<Intelligence>,
    @InjectRepository(Physical)
    private readonly physicalRepository: Repository<Physical>,
    @InjectRepository(Activity)
    private readonly activityRepository: Repository<Activity>,
    private readonly settingsService: SettingsService,
    private readonly dataSource: DataSource,
    private readonly projectOGuard: ProjectOStubGuardService,
  ) {
    this.loadActivities();
  }

  private loadActivities(): void {
    const possiblePaths = [
      path.join(__dirname, '../data/multiple-intelligences-questions.json'),
      path.join(process.cwd(), 'src/data/multiple-intelligences-questions.json'),
      path.join(process.cwd(), 'dist/data/multiple-intelligences-questions.json'),
    ];

    let filePath: string | null = null;
    for (const possiblePath of possiblePaths) {
      if (fs.existsSync(possiblePath)) {
        filePath = possiblePath;
        break;
      }
    }

    if (!filePath) {
      throw new Error('Could not find multiple-intelligences-questions.json file');
    }

    const fileContent = fs.readFileSync(filePath, 'utf-8');
    this.activitiesData = JSON.parse(fileContent);
  }

  private getActivityById(questionId: number): QuestionActivity | undefined {
    return this.activitiesData.questions.find((q) => q.id === questionId);
  }

  async create(createResponseDto: CreateResponseDto): Promise<Response> {
    const response = this.responseRepository.create(createResponseDto);
    return await this.responseRepository.save(response);
  }

  async findAll(options?: {
    personId?: string;
    activityId?: string;
    limit?: number;
    offset?: number;
  }): Promise<Response[]> {
    const where: FindOptionsWhere<Response> = {};

    if (options?.personId) {
      where.personId = options.personId;
    }

    if (options?.activityId) {
      where.activityId = options.activityId;
    }

    return await this.responseRepository.find({
      where,
      relations: ['person', 'activity'],
      order: { createdAt: 'DESC' },
      take: options?.limit || 100,
      skip: options?.offset || 0,
    });
  }

  async findOne(id: string): Promise<Response | null> {
    return await this.responseRepository.findOne({
      where: { id },
      relations: ['person', 'activity'],
    });
  }

  async findByPerson(personId: string): Promise<Response[]> {
    return await this.responseRepository.find({
      where: { personId },
      relations: ['activity'],
      order: { createdAt: 'DESC' },
    });
  }

  async findByActivity(activityId: string): Promise<Response[]> {
    return await this.responseRepository.find({
      where: { activityId },
      relations: ['person'],
      order: { createdAt: 'DESC' },
    });
  }

  async getPersonStats(personId: string): Promise<{
    totalResponses: number;
    totalScoreGained: number;
    averageTimeSpent: number;
  }> {
    const responses = await this.responseRepository.find({
      where: { personId },
    });

    const totalResponses = responses.length;
    const totalScoreGained = responses.reduce((sum, r) => sum + (r.scoreChange || 0), 0);
    const totalTimeSpent = responses.reduce((sum, r) => sum + (r.timeSpentSeconds || 0), 0);
    const averageTimeSpent = totalResponses > 0 ? totalTimeSpent / totalResponses : 0;

    return {
      totalResponses,
      totalScoreGained,
      averageTimeSpent,
    };
  }

  /**
   * Legacy helper: get or create the domain record (intelligence or physical) for a person,
   * initialising all attribute keys with the base score.
   */
  private async getOrCreateDomainRecord(
    domain: string,
    personId: string,
    baseScore: number,
  ): Promise<{ record: Intelligence | Physical; data: Record<string, number> }> {
    const isPhysical = domain === 'physical';
    const repo = isPhysical ? this.physicalRepository : this.intelligenceRepository;
    const attributeKeys = isPhysical ? PHYSICAL_ATTRIBUTES : LEGACY_INTELLIGENCE_ATTRIBUTES;

    const initialScores: Record<string, number> = {};
    for (const key of attributeKeys) {
      initialScores[key] = baseScore;
    }

    let record = await (repo as Repository<any>).findOne({ where: { personId } });

    if (!record) {
      record = (repo as Repository<any>).create({ personId, data: initialScores });
    } else if (!record.data) {
      record.data = { ...initialScores };
    } else {
      for (const key of attributeKeys) {
        if (record.data[key] === undefined) {
          record.data[key] = baseScore;
        }
      }
    }

    const data = record.data!;
    return { record, data };
  }

  async submitAnswer(
    activityId: string,
    optionValue: number,
    personId: string,
    timeSpentSeconds?: number,
    options?: SubmitAnswerOptions,
  ): Promise<SubmitAnswerResult> {
    const scoringModel = await this.settingsService.get('scoring.model');
    if (scoringModel === 'EVIDENCE_STEP') {
      return this.submitAnswerEvidenceStep(
        activityId,
        optionValue,
        personId,
        timeSpentSeconds,
        options,
      );
    }

    return this.submitAnswerLegacy(activityId, optionValue, personId, timeSpentSeconds);
  }

  private async submitAnswerLegacy(
    activityId: string,
    optionValue: number,
    personId: string,
    timeSpentSeconds?: number,
  ): Promise<SubmitAnswerResult> {
    const activity = await this.activityRepository.findOne({
      where: { id: activityId },
    });

    if (!activity) {
      throw new NotFoundException(`Activity with ID ${activityId} not found`);
    }

    const domain = activity.domain;
    const attribute = activity.attribute || activity.domain;

    const options = (activity.metadata?.options || []) as Array<{
      value: number;
      label: string;
      scoreAdjustment: number;
    }>;
    const selectedOption = options.find((opt: any) => opt.value === optionValue);

    if (!selectedOption) {
      throw new BadRequestException(
        `Option with value ${optionValue} not found for activity ${activityId}`,
      );
    }

    const scoreAdjustment = selectedOption.scoreAdjustment;

    const existingResponse = await this.responseRepository.findOne({
      where: { personId, activityId },
      order: { createdAt: 'DESC' },
    });

    const baseScore = this.activitiesData.scoring.baseScore;
    const { record: domainRecord, data: domainData } = await this.getOrCreateDomainRecord(
      domain,
      personId,
      baseScore,
    );

    if (domainData[attribute] === undefined) {
      domainData[attribute] = baseScore;
    }

    let actualScoreAdjustment = scoreAdjustment;

    if (existingResponse) {
      const oldScoreChange = existingResponse.scoreChange || 0;
      const scoreDelta = scoreAdjustment - oldScoreChange;
      actualScoreAdjustment = scoreDelta;

      const previousScore = domainData[attribute];

      existingResponse.responseData = {
        optionValue,
        attribute,
      };
      existingResponse.previousScore = previousScore;
      existingResponse.newScore = previousScore + scoreDelta;
      existingResponse.scoreChange = scoreAdjustment;
      if (timeSpentSeconds !== undefined) {
        existingResponse.timeSpentSeconds = timeSpentSeconds;
      }
      existingResponse.metadata = {
        ...existingResponse.metadata,
        activityType: activity.type,
        updated: true,
        oldScoreChange,
        scoreDelta,
      };

      await this.responseRepository.save(existingResponse);
    } else {
      const previousScore = domainData[attribute];

      await this.create({
        personId,
        activityId,
        domain: activity.domain,
        attribute: activity.attribute,
        responseData: {
          optionValue,
          attribute,
        },
        previousScore,
        newScore: previousScore + scoreAdjustment,
        scoreChange: scoreAdjustment,
        timeSpentSeconds,
        metadata: {
          activityType: activity.type,
        },
      });
    }

    domainData[attribute] += actualScoreAdjustment;
    domainData[attribute] = Math.max(0, Math.min(100, domainData[attribute]));

    const repo = domain === 'physical' ? this.physicalRepository : this.intelligenceRepository;
    await (repo as Repository<any>).save(domainRecord);

    return {
      scores: domainData,
      domain,
      ...(domain === 'intelligence' ? { intelligences: domainData } : {}),
    };
  }

  private async lockOrCreateScoreRecord(
    manager: EntityManager,
    isPhysical: boolean,
    personId: string,
    startScore: number,
  ): Promise<Intelligence | Physical> {
    const entityClass = isPhysical ? Physical : Intelligence;
    const keys: ReadonlyArray<string> = isPhysical
      ? PHYSICAL_ATTRIBUTES
      : INTELLIGENCE_KEYS.map((k) => toLegacyIntelligenceKey(k));

    const buildInitialScores = (): Record<string, number> => {
      const scores: Record<string, number> = {};
      for (const k of keys) {
        scores[k] = startScore;
      }
      return scores;
    };

    let record = await manager
      .createQueryBuilder(entityClass, 'score')
      .setLock('pessimistic_write')
      .where('score.personId = :personId', { personId })
      .getOne();

    if (!record) {
      await manager
        .createQueryBuilder()
        .insert()
        .into(entityClass)
        .values({ personId, data: buildInitialScores() as any, meta: {} })
        .orIgnore()
        .execute();

      record = await manager
        .createQueryBuilder(entityClass, 'score')
        .setLock('pessimistic_write')
        .where('score.personId = :personId', { personId })
        .getOne();
    }

    if (!record) {
      throw new NotFoundException(`Could not lock score record for person ${personId}`);
    }

    if (!record.data) {
      record.data = buildInitialScores();
    } else {
      for (const k of keys) {
        if (record.data[k] === undefined) {
          record.data[k] = startScore;
        }
      }
    }

    return record;
  }

  private async submitAnswerEvidenceStep(
    activityId: string,
    optionValue: number,
    personId: string,
    timeSpentSeconds?: number,
    options?: SubmitAnswerOptions,
  ): Promise<SubmitAnswerResult> {
    if (
      typeof optionValue !== 'number' ||
      !Number.isInteger(optionValue) ||
      optionValue < 1 ||
      optionValue > 5
    ) {
      throw new BadRequestException(`Answer code must be an integer between 1 and 5`);
    }

    const now = options?.now ?? new Date();
    if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
      throw new BadRequestException('Invalid answer timestamp');
    }

    const settings = await this.settingsService.getScoringSettings();
    const respondentRole = options?.respondentRole ?? null;

    let mappedEvent: ScoringEvent | null;
    try {
      mappedEvent = lensAnswerToEvent(optionValue, {
        respondentRole: respondentRole ?? undefined,
        settings,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Invalid answer code';
      throw new BadRequestException(message);
    }

    if (!mappedEvent) {
      throw new BadRequestException(`Answer code ${optionValue} did not produce a valid event`);
    }

    return this.dataSource.transaction(async (manager) => {
      const personRepo = manager.getRepository(Person);
      const activityRepo = manager.getRepository(Activity);
      const assessmentRepo = manager.getRepository(Assessment);
      const visitRepo = manager.getRepository(Visit);
      const responseRepo = manager.getRepository(Response);

      const person = await personRepo.findOne({ where: { id: personId } });
      if (!person) {
        throw new NotFoundException(`Person with ID ${personId} not found`);
      }

      const stubGuard = await this.projectOGuard.checkAndGuard(person, 'MATCHING');

      const activity = await activityRepo.findOne({
        where: { id: activityId },
        relations: ['assessment'],
      });

      if (!activity) {
        throw new NotFoundException(`Activity with ID ${activityId} not found`);
      }

      const metadataOptions = activity.metadata?.options;
      if (Array.isArray(metadataOptions) && metadataOptions.length > 0) {
        const matched = metadataOptions.find((opt: any) => opt?.value === optionValue);
        if (!matched) {
          throw new BadRequestException(
            `Option with value ${optionValue} not found for activity ${activityId}`,
          );
        }
      }

      const assessment =
        activity.assessment ??
        (activity.assessmentId
          ? await assessmentRepo.findOne({ where: { id: activity.assessmentId } })
          : null);

      const physical = isPhysicalActivity(activity);
      let canonicalKey: IntelligenceKey | PhysicalAttributeKey | null;
      let storageKey: string;

      if (physical) {
        canonicalKey = toPhysicalAttributeKey(activity.attribute);
        if (!canonicalKey) {
          throw new BadRequestException(
            `Activity ${activityId} does not map to a known physical attribute`,
          );
        }
        storageKey = canonicalKey;
      } else {
        canonicalKey = toIntelligenceKey(activity.intelligence ?? activity.attribute ?? '');
        if (!canonicalKey) {
          throw new BadRequestException(
            `Activity ${activityId} does not map to a known intelligence key`,
          );
        }
        storageKey = toLegacyIntelligenceKey(canonicalKey);
      }

      // Row-level lock (SELECT ... FOR UPDATE) serializes concurrent updates for this person
      const scoreRecord = await this.lockOrCreateScoreRecord(
        manager,
        physical,
        personId,
        settings.start,
      );

      // Find open visit for (personId, assessmentId)
      let visit = await visitRepo.findOne({
        where: {
          personId,
          assessmentId: activity.assessmentId,
          closedAt: IsNull(),
        },
        order: { openedAt: 'DESC' },
      });

      let visitResponses: Response[] = [];

      if (visit) {
        visitResponses = await responseRepo.find({
          where: { visitId: visit.id, personId, kind: 'ANSWER' },
          relations: ['activity'],
        });

        // 24-hour inactivity close rule
        let lastAnswerMs =
          visit.openedAt instanceof Date
            ? visit.openedAt.getTime()
            : new Date(visit.openedAt).getTime();
        for (const existing of visitResponses) {
          const ts = getResponseTimestamp(existing).getTime();
          if (ts > lastAnswerMs) {
            lastAnswerMs = ts;
          }
        }

        if (now.getTime() - lastAnswerMs >= VISIT_INACTIVITY_CLOSE_MS) {
          visit.closedAt = new Date(lastAnswerMs + VISIT_INACTIVITY_CLOSE_MS);
          await visitRepo.save(visit);
          visit = null;
          visitResponses = [];
        }
      }

      if (!visit) {
        // Capture scoreAtVisitStart at open
        const startSnapshot: Record<string, number> = {};
        if (physical) {
          for (const attr of PHYSICAL_ATTRIBUTES) {
            startSnapshot[attr] = Number(scoreRecord.data[attr] ?? settings.start);
          }
        } else {
          for (const k of INTELLIGENCE_KEYS) {
            const legacy = toLegacyIntelligenceKey(k);
            startSnapshot[k] = Number(scoreRecord.data[legacy] ?? settings.start);
          }
        }

        visit = visitRepo.create({
          personId,
          assessmentId: activity.assessmentId,
          source: 'LENS',
          visitDate: now,
          openedAt: now,
          closedAt: null,
          scoreAtVisitStart: startSnapshot,
          instrumentVersion: assessment?.activeVersion ?? activity.version ?? 1,
          respondentRoles: respondentRole ? [respondentRole] : [],
          idStub: stubGuard.idStub,
          consentStub: stubGuard.consentStub,
        });
        visit = await visitRepo.save(visit);
        visitResponses = [];
      } else if (respondentRole && !(visit.respondentRoles ?? []).includes(respondentRole)) {
        visit.respondentRoles = [...(visit.respondentRoles ?? []), respondentRole];
        await visitRepo.save(visit);
      }

      // Replace existing response inside this open visit for the same (activityId, respondentRole)
      const existingInVisit = visitResponses.find(
        (r) => r.activityId === activity.id && (r.respondentRole ?? null) === respondentRole,
      );

      const previousLiveScore = Number(scoreRecord.data[storageKey] ?? settings.start);
      let savedResponse: Response;

      if (existingInVisit) {
        existingInVisit.answerCode = optionValue;
        existingInVisit.target = mappedEvent.target;
        existingInVisit.strength = mappedEvent.strength;
        existingInVisit.activityVersion = activity.version ?? 1;
        existingInVisit.profileHidden =
          options?.profileHidden ?? existingInVisit.profileHidden ?? null;
        existingInVisit.observerId = options?.observerId ?? existingInVisit.observerId ?? null;
        existingInVisit.idStub = stubGuard.idStub;
        existingInVisit.consentStub = stubGuard.consentStub;
        existingInVisit.responseData = {
          optionValue,
          answerCode: optionValue,
          attribute: activity.attribute,
          ...(physical ? {} : { intelligence: canonicalKey }),
        };
        if (timeSpentSeconds !== undefined) {
          existingInVisit.timeSpentSeconds = timeSpentSeconds;
        }
        existingInVisit.metadata = {
          ...(existingInVisit.metadata ?? {}),
          activityType: activity.type,
          answeredAt: now.toISOString(),
          updated: true,
          ...(options?.delegatedObserver
            ? { delegatedObserver: true, recordedBy: options.recordedBy ?? null }
            : {}),
        };
        existingInVisit.updatedAt = now;
        existingInVisit.activity = activity;
        savedResponse = await responseRepo.save(existingInVisit);
      } else {
        const created = responseRepo.create({
          personId,
          activityId: activity.id,
          visitId: visit.id,
          domain: activity.domain,
          attribute: activity.attribute || canonicalKey,
          respondentRole,
          target: mappedEvent.target,
          strength: mappedEvent.strength,
          source: 'LENS',
          profileHidden: options?.profileHidden ?? null,
          observerId: options?.observerId ?? null,
          imported: false,
          idStub: stubGuard.idStub,
          consentStub: stubGuard.consentStub,
          kind: 'ANSWER',
          answerCode: optionValue,
          activityVersion: activity.version ?? 1,
          timeSpentSeconds,
          responseData: {
            optionValue,
            answerCode: optionValue,
            attribute: activity.attribute,
            ...(physical ? {} : { intelligence: canonicalKey }),
          },
          metadata: {
            activityType: activity.type,
            answeredAt: now.toISOString(),
            ...(options?.delegatedObserver
              ? { delegatedObserver: true, recordedBy: options.recordedBy ?? null }
              : {}),
          },
          createdAt: now,
          updatedAt: now,
        });
        created.activity = activity;
        savedResponse = await responseRepo.save(created);
        savedResponse.activity = activity;
        visitResponses.push(savedResponse);
      }

      if (options?.delegatedObserver) {
        this.logger.warn('URF_ADMIN submitted Lens answer on behalf of another observer (audited)');
      }

      // Recompute batch from scoreAtVisitStart for the affected key using current settings
      const validRespondentRoles = new Set<string>(['TEACHER', 'PARENT', 'FACILITATOR', 'STUDENT']);
      const batchEvents: ScoringEvent[] = [];
      for (const resp of visitResponses) {
        if (resolveKeyForResponse(resp, physical) !== canonicalKey) {
          continue;
        }
        if (resp.source === 'LENS' && resp.answerCode !== null && resp.answerCode !== undefined) {
          const role =
            resp.respondentRole && validRespondentRoles.has(resp.respondentRole)
              ? (resp.respondentRole as RespondentRole)
              : undefined;
          const reEvaluated = lensAnswerToEvent(resp.answerCode, {
            respondentRole: role,
            settings,
          });
          if (reEvaluated) {
            batchEvents.push({
              ...reEvaluated,
              profileHidden: resp.profileHidden ?? undefined,
              imported: resp.imported,
            });
            continue;
          }
        }
        batchEvents.push({
          target: resp.target ?? null,
          strength: Number(resp.strength ?? 0),
          profileHidden: resp.profileHidden ?? undefined,
          imported: resp.imported,
        });
      }

      const startScore = Number(visit.scoreAtVisitStart?.[canonicalKey] ?? settings.start);
      const newScore = applyBatch(startScore, batchEvents, settings);

      savedResponse.previousScore = previousLiveScore;
      savedResponse.newScore = newScore;
      savedResponse.scoreChange = newScore - previousLiveScore;
      await responseRepo.save(savedResponse);

      // Compute clearCount12m, lastEvidenceAt, band, reCheckDue across all person's evidence for this key
      const allPersonResponses = await responseRepo.find({
        where: { personId, kind: 'ANSWER' },
        relations: ['activity', 'visit'],
      });

      const clearEvidenceEvents: Array<{ strength: number; occurredAt: Date }> = [];
      let lastEvidenceAt: Date | null = null;
      for (const resp of allPersonResponses) {
        if (resolveKeyForResponse(resp, physical) !== canonicalKey) {
          continue;
        }
        const strength = Number(resp.strength ?? 0);
        if (strength > 0) {
          const occurredAt = getResponseEvidenceTimestamp(resp);
          clearEvidenceEvents.push({ strength, occurredAt });
          if (!lastEvidenceAt || occurredAt.getTime() > lastEvidenceAt.getTime()) {
            lastEvidenceAt = occurredAt;
          }
        }
      }

      const clearCount12m = countClearEventsInWindow(
        clearEvidenceEvents,
        now,
        settings.clearWindowDays,
      );
      const band = getBand(newScore, clearCount12m, settings);
      const reCheckDue = isReCheckDue(lastEvidenceAt, now, settings);

      scoreRecord.data = {
        ...scoreRecord.data,
        [storageKey]: newScore,
      };
      scoreRecord.meta = {
        ...(scoreRecord.meta ?? {}),
        [storageKey]: {
          clearCount12m,
          lastEvidenceAt: lastEvidenceAt ? lastEvidenceAt.toISOString() : null,
          band,
          reCheckDue,
        },
      };

      const scoreRepo = physical
        ? manager.getRepository(Physical)
        : manager.getRepository(Intelligence);
      await (scoreRepo as Repository<any>).save(scoreRecord);

      // Auto-close visit if all active statements in this assessment have been answered
      if (activity.assessmentId) {
        const rawActive = await activityRepo.find({
          where: { assessmentId: activity.assessmentId, isActive: true },
        });
        const activeActivities = filterActiveActivitiesForVersion(
          rawActive,
          assessment?.activeVersion,
        );
        if (activeActivities.length > 0) {
          const answeredIds = new Set(
            visitResponses.map((r) => r.activityId).filter((id): id is string => Boolean(id)),
          );
          if (activeActivities.every((a) => answeredIds.has(a.id))) {
            visit.closedAt = now;
            await visitRepo.save(visit);
          }
        }
      }

      return {
        scores: scoreRecord.data,
        domain: physical ? 'physical' : 'intelligence',
        ...(physical ? {} : { intelligences: scoreRecord.data }),
        meta: scoreRecord.meta,
        visitId: visit.id,
        visitClosed: visit.closedAt !== null,
        scoringModel: 'EVIDENCE_STEP',
      };
    });
  }
}
