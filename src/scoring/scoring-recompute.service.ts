import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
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
import { Intelligence } from '../entities/intelligence.entity';
import { Person } from '../entities/person.entity';
import { Physical } from '../entities/physical.entity';
import { Response } from '../entities/response.entity';
import { SettingsService } from '../settings/settings.service';
import { lensAnswerToEvent, observationToEvent, recompute } from './evidence-step';
import type { RecomputeEvent, RespondentRole, ScoreMetaMap, ScoringSettings } from './types';

export interface RecomputePersonResult {
  personId: string;
  intelligence: {
    data: Record<string, number>;
    meta: ScoreMetaMap;
  };
  physical?: {
    data: Record<string, number>;
    meta: ScoreMetaMap;
  };
}

export interface RecomputeAllResult {
  recomputedCount: number;
  personIds: string[];
}

const VALID_RESPONDENT_ROLES: ReadonlySet<string> = new Set<RespondentRole>([
  'TEACHER',
  'PARENT',
  'FACILITATOR',
  'STUDENT',
]);

function asRespondentRole(value: string | null | undefined): RespondentRole | undefined {
  if (!value) {
    return undefined;
  }
  return VALID_RESPONDENT_ROLES.has(value) ? (value as RespondentRole) : undefined;
}

function isPhysicalResponse(response: Response): boolean {
  const kind = response.activity?.assessmentKind;
  if (kind === 'PHYSICAL' || kind === 'VISION') {
    return true;
  }
  return (response.domain ?? response.activity?.domain ?? '').toLowerCase() === 'physical';
}

function resolveIntelligenceKeyForResponse(response: Response): IntelligenceKey | null {
  return toIntelligenceKey(
    response.activity?.intelligence ?? response.attribute ?? response.activity?.attribute ?? '',
  );
}

function resolvePhysicalKeyForResponse(response: Response): PhysicalAttributeKey | null {
  return toPhysicalAttributeKey(response.attribute ?? response.activity?.attribute ?? '');
}

function toRecomputeEvent(response: Response, settings: ScoringSettings): RecomputeEvent | null {
  const visitId = response.visitId ?? response.id;
  const occurredAt =
    response.metadata?.answeredAt && typeof response.metadata.answeredAt === 'string'
      ? new Date(response.metadata.answeredAt)
      : response.createdAt;
  const visitDate = response.visit?.visitDate ?? occurredAt;

  if (response.kind === 'OVERRIDE' || response.source === 'OVERRIDE') {
    if (response.setValue === null || response.setValue === undefined) {
      return null;
    }
    return {
      id: response.id,
      visitId,
      visitDate,
      kind: 'OVERRIDE',
      source: 'OVERRIDE',
      setValue: Number(response.setValue),
      occurredAt,
    };
  }

  // Re-evaluate Lens answers with current settings so setting edits take effect on recompute
  if (
    response.source === 'LENS' &&
    response.answerCode !== null &&
    response.answerCode !== undefined
  ) {
    const mapped = lensAnswerToEvent(response.answerCode, {
      respondentRole: asRespondentRole(response.respondentRole),
      settings,
    });
    if (!mapped) {
      return null;
    }
    return {
      id: response.id,
      visitId,
      visitDate,
      kind: 'EVIDENCE',
      source: 'LENS',
      target: mapped.target,
      strength: mapped.strength,
      profileHidden: response.profileHidden ?? undefined,
      imported: response.imported,
      occurredAt,
    };
  }

  // Re-evaluate Session and Rehearsal observations with current settings when raw score is recorded
  if (
    response.source === 'SESSION' &&
    response.answerCode !== null &&
    response.answerCode !== undefined &&
    response.metadata &&
    Object.prototype.hasOwnProperty.call(response.metadata, 'roleWeight')
  ) {
    const rawRoleWeight = response.metadata.roleWeight;
    const roleWeight =
      rawRoleWeight === null || rawRoleWeight === undefined ? null : Number(rawRoleWeight);
    const mapped = observationToEvent(
      response.answerCode,
      roleWeight,
      response.profileHidden ?? true,
      {
        respondentRole: asRespondentRole(response.respondentRole),
        settings,
      },
    );
    if (!mapped) {
      return null;
    }
    return {
      id: response.id,
      visitId,
      visitDate,
      kind: 'EVIDENCE',
      source: 'SESSION',
      target: mapped.target,
      strength: mapped.strength,
      profileHidden: response.profileHidden ?? undefined,
      imported: response.imported,
      occurredAt,
    };
  }

  if (
    response.source === 'REHEARSAL' &&
    response.answerCode !== null &&
    response.answerCode !== undefined
  ) {
    const mapped = observationToEvent(response.answerCode, null, response.profileHidden ?? true, {
      respondentRole: asRespondentRole(response.respondentRole),
      settings,
    });
    if (!mapped) {
      return null;
    }
    return {
      id: response.id,
      visitId,
      visitDate,
      kind: 'EVIDENCE',
      source: 'REHEARSAL',
      target: mapped.target,
      strength: mapped.strength,
      profileHidden: response.profileHidden ?? undefined,
      imported: response.imported,
      occurredAt,
    };
  }

  // Skip legacy responses that do not carry evidence-step fields
  if (response.strength === null || response.strength === undefined) {
    return null;
  }

  const alpha =
    response.source === 'IMPORT' &&
    response.metadata?.alpha !== undefined &&
    Number.isFinite(Number(response.metadata.alpha))
      ? Number(response.metadata.alpha)
      : undefined;

  return {
    id: response.id,
    visitId,
    visitDate,
    kind: 'EVIDENCE',
    source: (response.source as RecomputeEvent['source']) ?? 'LENS',
    target: response.target ?? null,
    strength: Number(response.strength),
    alpha,
    profileHidden: response.profileHidden ?? undefined,
    imported: response.imported,
    occurredAt,
  };
}

@Injectable()
export class ScoringRecomputeService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly settingsService: SettingsService,
  ) {}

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

  private async lockOrCreatePhysical(
    manager: EntityManager,
    personId: string,
    startScore: number,
  ): Promise<Physical> {
    let record = await manager
      .createQueryBuilder(Physical, 'score')
      .setLock('pessimistic_write')
      .where('score.personId = :personId', { personId })
      .getOne();

    if (!record) {
      const initialData: Record<string, number> = {};
      for (const attr of PHYSICAL_ATTRIBUTES) {
        initialData[attr] = startScore;
      }
      await manager
        .createQueryBuilder()
        .insert()
        .into(Physical)
        .values({ personId, data: initialData as any, meta: {} })
        .orIgnore()
        .execute();

      record = await manager
        .createQueryBuilder(Physical, 'score')
        .setLock('pessimistic_write')
        .where('score.personId = :personId', { personId })
        .getOne();
    }

    if (!record) {
      throw new NotFoundException(
        `Could not load or create physical record for person ${personId}`,
      );
    }
    return record;
  }

  async recomputeIntelligenceInTransaction(
    manager: EntityManager,
    personId: string,
    settings: ScoringSettings,
    now: Date = new Date(),
  ): Promise<{ data: Record<string, number>; meta: ScoreMetaMap }> {
    const responseRepo = manager.getRepository(Response);
    const responses = await responseRepo.find({
      where: { personId },
      relations: ['activity', 'visit'],
      order: { createdAt: 'ASC' },
    });

    const intelEventsByKey = new Map<IntelligenceKey, RecomputeEvent[]>();
    for (const k of INTELLIGENCE_KEYS) {
      intelEventsByKey.set(k, []);
    }

    for (const response of responses) {
      if (isPhysicalResponse(response)) {
        continue;
      }
      const event = toRecomputeEvent(response, settings);
      if (!event) {
        continue;
      }
      const intelKey = resolveIntelligenceKeyForResponse(response);
      if (intelKey) {
        intelEventsByKey.get(intelKey)!.push(event);
      }
    }

    const intelligenceRecord = await this.lockOrCreateIntelligence(
      manager,
      personId,
      settings.start,
    );
    const nextIntelData: Record<string, number> = { ...(intelligenceRecord.data ?? {}) };
    const nextIntelMeta: ScoreMetaMap = { ...(intelligenceRecord.meta ?? {}) };

    for (const key of INTELLIGENCE_KEYS) {
      const legacyKey = toLegacyIntelligenceKey(key);
      const result = recompute(intelEventsByKey.get(key) ?? [], { settings, now });
      nextIntelData[legacyKey] = result.score;
      nextIntelMeta[legacyKey] = {
        clearCount12m: result.clearCount12m,
        lastEvidenceAt: result.lastEvidenceAt ? result.lastEvidenceAt.toISOString() : null,
        band: result.band,
        reCheckDue: result.reCheckDue,
      };
    }

    intelligenceRecord.data = nextIntelData;
    intelligenceRecord.meta = nextIntelMeta;
    await manager.getRepository(Intelligence).save(intelligenceRecord);

    return { data: nextIntelData, meta: nextIntelMeta };
  }

  async recomputePerson(personId: string, now: Date = new Date()): Promise<RecomputePersonResult> {
    const settings = await this.settingsService.getScoringSettings();

    return this.dataSource.transaction(async (manager) => {
      const personRepo = manager.getRepository(Person);
      const person = await personRepo.findOne({ where: { id: personId } });
      if (!person) {
        throw new NotFoundException(`Person with ID ${personId} not found`);
      }

      const responseRepo = manager.getRepository(Response);
      const responses = await responseRepo.find({
        where: { personId },
        relations: ['activity', 'visit'],
        order: { createdAt: 'ASC' },
      });

      const intelEventsByKey = new Map<IntelligenceKey, RecomputeEvent[]>();
      for (const k of INTELLIGENCE_KEYS) {
        intelEventsByKey.set(k, []);
      }

      const physicalEventsByKey = new Map<PhysicalAttributeKey, RecomputeEvent[]>();
      for (const attr of PHYSICAL_ATTRIBUTES) {
        physicalEventsByKey.set(attr, []);
      }

      let hasPhysicalEvents = false;
      for (const response of responses) {
        const event = toRecomputeEvent(response, settings);
        if (!event) {
          continue;
        }
        if (isPhysicalResponse(response)) {
          const attr = resolvePhysicalKeyForResponse(response);
          if (attr) {
            physicalEventsByKey.get(attr)!.push(event);
            hasPhysicalEvents = true;
          }
        } else {
          const intelKey = resolveIntelligenceKeyForResponse(response);
          if (intelKey) {
            intelEventsByKey.get(intelKey)!.push(event);
          }
        }
      }

      const intelligenceRecord = await this.lockOrCreateIntelligence(
        manager,
        personId,
        settings.start,
      );
      const nextIntelData: Record<string, number> = { ...(intelligenceRecord.data ?? {}) };
      const nextIntelMeta: ScoreMetaMap = { ...(intelligenceRecord.meta ?? {}) };

      for (const key of INTELLIGENCE_KEYS) {
        const legacyKey = toLegacyIntelligenceKey(key);
        const result = recompute(intelEventsByKey.get(key) ?? [], { settings, now });
        nextIntelData[legacyKey] = result.score;
        nextIntelMeta[legacyKey] = {
          clearCount12m: result.clearCount12m,
          lastEvidenceAt: result.lastEvidenceAt ? result.lastEvidenceAt.toISOString() : null,
          band: result.band,
          reCheckDue: result.reCheckDue,
        };
      }

      intelligenceRecord.data = nextIntelData;
      intelligenceRecord.meta = nextIntelMeta;
      await manager.getRepository(Intelligence).save(intelligenceRecord);

      let physicalOutput: { data: Record<string, number>; meta: ScoreMetaMap } | undefined;
      const existingPhysical = hasPhysicalEvents
        ? await this.lockOrCreatePhysical(manager, personId, settings.start)
        : await manager
            .createQueryBuilder(Physical, 'score')
            .setLock('pessimistic_write')
            .where('score.personId = :personId', { personId })
            .getOne();

      if (existingPhysical) {
        const nextPhysData: Record<string, number> = { ...(existingPhysical.data ?? {}) };
        const nextPhysMeta: ScoreMetaMap = { ...(existingPhysical.meta ?? {}) };
        for (const attr of PHYSICAL_ATTRIBUTES) {
          const result = recompute(physicalEventsByKey.get(attr) ?? [], { settings, now });
          nextPhysData[attr] = result.score;
          nextPhysMeta[attr] = {
            clearCount12m: result.clearCount12m,
            lastEvidenceAt: result.lastEvidenceAt ? result.lastEvidenceAt.toISOString() : null,
            band: result.band,
            reCheckDue: result.reCheckDue,
          };
        }
        existingPhysical.data = nextPhysData;
        existingPhysical.meta = nextPhysMeta;
        await manager.getRepository(Physical).save(existingPhysical);
        physicalOutput = { data: nextPhysData, meta: nextPhysMeta };
      }

      return {
        personId,
        intelligence: {
          data: nextIntelData,
          meta: nextIntelMeta,
        },
        ...(physicalOutput ? { physical: physicalOutput } : {}),
      };
    });
  }

  async recomputeAll(now: Date = new Date()): Promise<RecomputeAllResult> {
    const people = await this.dataSource.getRepository(Person).find({ select: ['id'] });
    const personIds: string[] = [];

    for (const person of people) {
      await this.recomputePerson(person.id, now);
      personIds.push(person.id);
    }

    return {
      recomputedCount: personIds.length,
      personIds,
    };
  }
}
