import 'reflect-metadata';
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ValidationPipe,
} from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { DataSource } from 'typeorm';
import { RolesGuard } from '../../auth/roles.guard';
import { Intelligence } from '../../entities/intelligence.entity';
import { Person } from '../../entities/person.entity';
import { Physical } from '../../entities/physical.entity';
import { Response } from '../../entities/response.entity';
import { Visit } from '../../entities/visit.entity';
import { DEFAULT_SCORING_SETTINGS, type IntelligenceKey, type ScoringModel } from '../../scoring';
import { ScoringRecomputeService } from '../../scoring/scoring-recompute.service';
import type { SettingsService } from '../../settings/settings.service';
import { ConsentService } from '../../project-o/consent.service';
import { IdentityService } from '../../project-o/identity.service';
import { ProjectOStubGuardService } from '../../project-o/project-o-guard.service';
import { CreateSessionObservationDto } from './dto/create-session-observation.dto';
import {
  TOO_FEW_TO_COMPARE_FLAG,
  buildFairnessReport,
  type FairnessObservationRecord,
} from './fairness.helper';
import {
  mapRehearsalOutcomeToScore,
  mapRehearsalToEvents,
  mapRehearsalToObservationScores,
} from './rehearsal.helper';
import { SessionsController } from './sessions.controller';
import { SessionsService } from './sessions.service';

const round1 = (value: number): number => Math.round(value * 10) / 10;

const PERSON_1_ID = '11111111-1111-4111-8111-111111111111';
const PERSON_2_ID = '22222222-2222-4222-8222-222222222222';
const PERSON_REAL_ID = '33333333-3333-4333-8333-333333333333';
const OBSERVER_A_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OBSERVER_B_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

interface MockDb {
  people: Person[];
  visits: Visit[];
  responses: Response[];
  intelligences: Intelligence[];
  physicals: Physical[];
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a instanceof Date && b instanceof Date) {
    return a.getTime() === b.getTime();
  }
  return a === b;
}

function matchesWhere(row: Record<string, any>, where: Record<string, any>): boolean {
  return Object.entries(where).every(([key, val]) => sameValue(row[key], val));
}

function createHarness(initialModel: ScoringModel = 'EVIDENCE_STEP') {
  const db: MockDb = {
    people: [
      {
        id: PERSON_1_ID,
        name: 'Student One',
        yob: 2010,
        username: 'student1',
        password: 'x',
        role: 'STUDENT',
        gender: 'F',
        shade: 'purpleHEAR',
        metadata: { code: 'P-01', sample: true },
      } as unknown as Person,
      {
        id: PERSON_2_ID,
        name: 'Student Two',
        yob: 2011,
        username: 'student2',
        password: 'x',
        role: 'STUDENT',
        gender: 'M',
        shade: 'purpleVISION',
        metadata: { code: 'P-02', sample: true },
      } as unknown as Person,
      {
        id: PERSON_REAL_ID,
        name: 'Real Student',
        yob: 2010,
        username: 'realstudent',
        password: 'x',
        role: 'STUDENT',
        gender: 'F',
        shade: 'purpleMIND',
        metadata: null,
      } as unknown as Person,
    ],
    visits: [],
    responses: [],
    intelligences: [],
    physicals: [],
  };

  let seq = 1;
  const nextId = (prefix: string) => `${prefix}-${String(seq++).padStart(4, '0')}`;
  let currentModel: ScoringModel = initialModel;
  const lockCalls: Array<{ entity: unknown; mode: string }> = [];

  const hydrateResponse = (r: Response): Response => ({
    ...r,
    visit: r.visitId ? (db.visits.find((v) => v.id === r.visitId) ?? r.visit ?? null) : null,
    person: db.people.find((p) => p.id === r.personId) ?? r.person,
  });

  const personRepo = {
    findOne: jest.fn(
      async ({ where }: any) => db.people.find((p) => matchesWhere(p, where)) ?? null,
    ),
    find: jest.fn(async () => db.people),
  };

  const visitRepo = {
    findOne: jest.fn(async ({ where, order }: any) => {
      const matches = db.visits.filter((v) => matchesWhere(v, where));
      if (order?.openedAt === 'DESC') {
        matches.sort((a, b) => b.openedAt.getTime() - a.openedAt.getTime());
      }
      return matches[0] ?? null;
    }),
    create: jest.fn((data: Partial<Visit>) => ({ ...data }) as Visit),
    save: jest.fn(async (entity: Visit) => {
      if (!entity.id) {
        const created = {
          ...entity,
          id: nextId('visit'),
          createdAt: entity.createdAt ?? new Date(),
          updatedAt: entity.updatedAt ?? new Date(),
        } as Visit;
        db.visits.push(created);
        return created;
      }
      const idx = db.visits.findIndex((v) => v.id === entity.id);
      if (idx >= 0) {
        db.visits[idx] = { ...db.visits[idx], ...entity };
        return db.visits[idx];
      }
      db.visits.push(entity);
      return entity;
    }),
  };

  const responseRepo = {
    find: jest.fn(async ({ where }: any) =>
      db.responses.filter((r) => matchesWhere(r, where)).map(hydrateResponse),
    ),
    create: jest.fn((data: Partial<Response>) => ({ ...data }) as Response),
    save: jest.fn(async (entity: Response) => {
      const copy = { ...entity };
      if (!copy.id) {
        copy.id = nextId('resp');
        copy.createdAt = copy.createdAt ?? new Date();
        copy.updatedAt = copy.updatedAt ?? new Date();
        db.responses.push(copy);
        return hydrateResponse(copy);
      }
      const idx = db.responses.findIndex((r) => r.id === copy.id);
      if (idx >= 0) {
        db.responses[idx] = { ...db.responses[idx], ...copy };
        return hydrateResponse(db.responses[idx]);
      }
      db.responses.push(copy);
      return hydrateResponse(copy);
    }),
  };

  const intelligenceRepo = {
    findOne: jest.fn(
      async ({ where }: any) => db.intelligences.find((i) => matchesWhere(i, where)) ?? null,
    ),
    save: jest.fn(async (entity: Intelligence) => {
      if (!entity.id) {
        const created = { ...entity, id: nextId('intel') } as Intelligence;
        db.intelligences.push(created);
        return created;
      }
      const idx = db.intelligences.findIndex((i) => i.id === entity.id);
      if (idx >= 0) {
        db.intelligences[idx] = { ...db.intelligences[idx], ...entity };
        return db.intelligences[idx];
      }
      db.intelligences.push(entity);
      return entity;
    }),
  };

  const physicalRepo = {
    save: jest.fn(async (entity: Physical) => entity),
  };

  const createQueryBuilder = jest.fn((entityClass?: unknown) => {
    let targetEntity = entityClass;
    let personFilter: string | null = null;
    let insertValues: any = null;

    const qb = {
      setLock: jest.fn((mode: string) => {
        lockCalls.push({ entity: targetEntity, mode });
        return qb;
      }),
      where: jest.fn((_clause: string, params: { personId: string }) => {
        personFilter = params.personId;
        return qb;
      }),
      getOne: jest.fn(async () => {
        const list = targetEntity === Physical ? db.physicals : db.intelligences;
        return list.find((row) => row.personId === personFilter) ?? null;
      }),
      insert: jest.fn(() => qb),
      into: jest.fn((entity: unknown) => {
        targetEntity = entity;
        return qb;
      }),
      values: jest.fn((vals: any) => {
        insertValues = vals;
        return qb;
      }),
      orIgnore: jest.fn(() => qb),
      execute: jest.fn(async () => {
        if (targetEntity === Intelligence) {
          if (!db.intelligences.some((i) => i.personId === insertValues.personId)) {
            db.intelligences.push({ id: nextId('intel'), ...insertValues });
          }
        }
        return { raw: [], identifiers: [] };
      }),
    };
    return qb;
  });

  const manager = {
    getRepository: jest.fn((entity: unknown) => {
      if (entity === Person) return personRepo;
      if (entity === Visit) return visitRepo;
      if (entity === Response) return responseRepo;
      if (entity === Intelligence) return intelligenceRepo;
      if (entity === Physical) return physicalRepo;
      throw new Error(`Unexpected repository: ${String(entity)}`);
    }),
    createQueryBuilder,
  };

  const dataSource = {
    transaction: jest.fn(async <T>(work: (m: typeof manager) => Promise<T>) => work(manager)),
    getRepository: jest.fn((entity: unknown) => {
      if (entity === Person) return personRepo;
      if (entity === Response) return responseRepo;
      throw new Error(`Unexpected repository: ${String(entity)}`);
    }),
  } as unknown as DataSource;

  const settingsService = {
    getScoringSettings: jest.fn(async () => ({
      ...DEFAULT_SCORING_SETTINGS,
      model: currentModel,
    })),
  } as unknown as SettingsService;

  const recomputeService = new ScoringRecomputeService(dataSource, settingsService);
  const projectOGuard = new ProjectOStubGuardService(new IdentityService(), new ConsentService());
  const service = new SessionsService(dataSource, settingsService, recomputeService, projectOGuard);

  return {
    db,
    service,
    lockCalls,
    setModel: (model: ScoringModel) => {
      currentModel = model;
    },
  };
}

describe('CreateSessionObservationDto validation', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });

  const validateBody = (payload: Record<string, unknown>) =>
    pipe.transform(payload, {
      type: 'body',
      metatype: CreateSessionObservationDto,
    });

  const validPayload = () => ({
    personId: PERSON_1_ID,
    sessionDate: '2026-11-24',
    sessionCode: 'S1',
    role: 'Waterer & checker',
    observerId: OBSERVER_A_ID,
    profileHidden: true,
    scores: {
      nat: 3,
      intra: 2,
      kin: null,
    },
  });

  it('accepts a valid nature-session observation payload with 0-3 and null scores', async () => {
    const result = await validateBody(validPayload());
    expect(result).toBeInstanceOf(CreateSessionObservationDto);
    expect(result.scores.nat).toBe(3);
    expect(result.scores.kin).toBeNull();
  });

  it('rejects out-of-range, non-integer, and non-numeric scores', async () => {
    await expect(validateBody({ ...validPayload(), scores: { nat: 4 } })).rejects.toThrow(
      BadRequestException,
    );

    await expect(validateBody({ ...validPayload(), scores: { nat: -1 } })).rejects.toThrow(
      BadRequestException,
    );

    await expect(validateBody({ ...validPayload(), scores: { nat: 1.5 } })).rejects.toThrow(
      BadRequestException,
    );

    await expect(validateBody({ ...validPayload(), scores: { nat: '3' } })).rejects.toThrow(
      BadRequestException,
    );
  });

  it('rejects unknown keys on both top-level DTO and scores object', async () => {
    await expect(validateBody({ ...validPayload(), extraField: 'nope' })).rejects.toThrow(
      BadRequestException,
    );

    await expect(validateBody({ ...validPayload(), scores: { nat: 3, foo: 2 } })).rejects.toThrow(
      BadRequestException,
    );

    await expect(validateBody({ ...validPayload(), scores: { NATURALISTIC: 3 } })).rejects.toThrow(
      BadRequestException,
    );
  });

  it('rejects unknown sessionCode, unknown role, or role belonging to another session', async () => {
    await expect(validateBody({ ...validPayload(), sessionCode: 'S99' })).rejects.toThrow(
      BadRequestException,
    );

    await expect(validateBody({ ...validPayload(), role: 'Nonexistent role' })).rejects.toThrow(
      BadRequestException,
    );

    // "Maker" exists in S2, not S1
    await expect(
      validateBody({ ...validPayload(), sessionCode: 'S1', role: 'Maker' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects invalid calendar dates and all-null scores', async () => {
    await expect(validateBody({ ...validPayload(), sessionDate: '2026-02-30' })).rejects.toThrow(
      BadRequestException,
    );

    await expect(
      validateBody({ ...validPayload(), scores: { nat: null, spa: null } }),
    ).rejects.toThrow(BadRequestException);
  });
});

describe('SessionsService.recordObservation', () => {
  it('stores SESSION evidence rows and recomputes into shared intelligence scores under EVIDENCE_STEP', async () => {
    const { db, service, lockCalls } = createHarness('EVIDENCE_STEP');
    const now = new Date('2026-12-17T12:00:00Z');

    const result = await service.recordObservation(
      {
        personId: PERSON_1_ID,
        sessionDate: '2026-11-24',
        sessionCode: 'S1',
        role: 'Waterer & checker',
        observerId: OBSERVER_A_ID,
        profileHidden: true,
        scores: { nat: 3, intra: 2, kin: 1, spa: null },
      },
      { now },
    );

    expect(result.scoringModel).toBe('EVIDENCE_STEP');
    expect(result.scoresUpdated).toBe(true);
    expect(lockCalls.some((c) => c.entity === Intelligence && c.mode === 'pessimistic_write')).toBe(
      true,
    );

    // From START 50: nat (3, strength 1.0) -> 55.0; intra (2, strength 0.5) -> 52.5; kin (1, glimpse) -> 50.0
    expect(round1(result.intelligence!.data.NATURALISTIC)).toBe(55.0);
    expect(round1(result.intelligence!.data.INTRAPERSONAL)).toBe(52.5);
    expect(round1(result.intelligence!.data.BODILY_KINESTHETIC)).toBe(50.0);
    expect(result.intelligence!.meta.NATURALISTIC.clearCount12m).toBe(1);
    expect(result.intelligence!.meta.NATURALISTIC.band).toBe('UNDER_RESEARCH');

    // Stored response rows carry source SESSION, observerId, profileHidden, target, strength
    expect(db.responses).toHaveLength(3);
    for (const r of db.responses) {
      expect(r.source).toBe('SESSION');
      expect(r.observerId).toBe(OBSERVER_A_ID);
      expect(r.profileHidden).toBe(true);
    }
    const glimpseRow = db.responses.find((r) => r.attribute === 'kin')!;
    expect(glimpseRow.target).toBeNull();
    expect(glimpseRow.strength).toBe(0);
  });

  it('applies roleWeight on score 0 only when the role lists that intelligence, and halves strength when profileHidden is false', async () => {
    const { db, service } = createHarness('EVIDENCE_STEP');
    const now = new Date('2026-12-17T12:00:00Z');

    // S3 Namer lists { lin: 0.8, nat: 0.4 }; it does NOT list kin.
    const r1 = await service.recordObservation(
      {
        personId: PERSON_1_ID,
        sessionDate: '2026-12-08',
        sessionCode: 'S3',
        role: 'Namer',
        observerId: OBSERVER_A_ID,
        profileHidden: true,
        scores: { lin: 0, kin: 0 },
      },
      { now },
    );

    const linEvent = r1.eventsRecorded.find((e) => e.intelligence === 'lin')!;
    const kinEvent = r1.eventsRecorded.find((e) => e.intelligence === 'kin')!;
    expect(linEvent.roleWeight).toBe(0.8);
    expect(linEvent.target).toBe(0);
    expect(linEvent.strength).toBeCloseTo(0.4, 6); // 0.5 * 0.8
    expect(kinEvent.roleWeight).toBeNull();
    expect(kinEvent.strength).toBe(0);

    // 50 + 0.1 * 0.4 * (0 - 50) = 48.0; kin stays 50.0
    expect(round1(r1.intelligence!.data.LINGUISTIC)).toBe(48.0);
    expect(round1(r1.intelligence!.data.BODILY_KINESTHETIC)).toBe(50.0);

    // profileHidden === false halves strength and is stored
    const r2 = await service.recordObservation(
      {
        personId: PERSON_1_ID,
        sessionDate: '2026-12-10',
        sessionCode: 'S3',
        role: 'Spotter',
        observerId: OBSERVER_B_ID,
        profileHidden: false,
        scores: { kin: 3 },
      },
      { now },
    );

    const seenEvent = r2.eventsRecorded.find((e) => e.intelligence === 'kin')!;
    expect(seenEvent.profileHidden).toBe(false);
    expect(seenEvent.strength).toBeCloseTo(0.5, 6); // 1.0 * 0.5
    // 50 + 0.1 * 0.5 * (100 - 50) = 52.5
    expect(round1(r2.intelligence!.data.BODILY_KINESTHETIC)).toBe(52.5);
    const seenRow = db.responses.find((r) => r.id === seenEvent.responseId)!;
    expect(seenRow.profileHidden).toBe(false);
  });

  it('groups same (person, sessionDate, observer) into one visit and opens a new visit when observer changes on the same date', async () => {
    const { db, service } = createHarness('EVIDENCE_STEP');
    const now = new Date('2026-12-17T12:00:00Z');

    const first = await service.recordObservation(
      {
        personId: PERSON_1_ID,
        sessionDate: '2026-12-10',
        sessionCode: 'S3',
        role: 'Spotter',
        observerId: OBSERVER_A_ID,
        profileHidden: true,
        scores: { nat: 2 },
      },
      { now },
    );

    // Same person, same date, SAME observer -> same visit
    const sameObserver = await service.recordObservation(
      {
        personId: PERSON_1_ID,
        sessionDate: '2026-12-10',
        sessionCode: 'S3',
        role: 'Spotter',
        observerId: OBSERVER_A_ID,
        profileHidden: true,
        scores: { spa: 3 },
      },
      { now },
    );

    expect(sameObserver.visitId).toBe(first.visitId);
    expect(db.visits).toHaveLength(1);

    // Same person, same date, DIFFERENT observer -> NEW visit
    const differentObserver = await service.recordObservation(
      {
        personId: PERSON_1_ID,
        sessionDate: '2026-12-10',
        sessionCode: 'S3',
        role: 'Spotter',
        observerId: OBSERVER_B_ID,
        profileHidden: false,
        scores: { nat: 3 },
      },
      { now },
    );

    expect(differentObserver.visitId).not.toBe(first.visitId);
    expect(db.visits).toHaveLength(2);
    expect(db.visits[0].source).toBe('SESSION');
    expect(db.visits[1].source).toBe('SESSION');

    // Visit 1: 50 -> 52.5 (nat: 2, str 0.5). Visit 2: 52.5 -> 52.5 + 0.05*(100 - 52.5) = 54.875 -> 54.9
    expect(round1(differentObserver.intelligence!.data.NATURALISTIC)).toBe(54.9);
  });

  it('recomputes Session observations together with prior Lens responses in the same intelligence record', async () => {
    const { db, service } = createHarness('EVIDENCE_STEP');
    const lensVisit: Visit = {
      id: 'visit-lens-1',
      personId: PERSON_1_ID,
      assessmentId: 'asmt-lens',
      source: 'LENS',
      visitDate: new Date('2026-11-01T00:00:00Z'),
      openedAt: new Date('2026-11-01T00:00:00Z'),
      closedAt: new Date('2026-11-01T01:00:00Z'),
      scoreAtVisitStart: { nat: 50 },
      instrumentVersion: 1,
      respondentRoles: ['TEACHER'],
      observerId: null,
      sessionCode: null,
      sessionRole: null,
      idStub: false,
      consentStub: false,
    } as unknown as Visit;
    db.visits.push(lensVisit);

    // 8 x code 1 on nat in Lens -> 78.5
    for (let i = 0; i < 8; i += 1) {
      db.responses.push({
        id: `lens-r-${i}`,
        personId: PERSON_1_ID,
        activityId: `act-${i}`,
        visitId: lensVisit.id,
        domain: 'intelligence',
        attribute: 'naturalistic',
        source: 'LENS',
        kind: 'ANSWER',
        answerCode: 1,
        target: 100,
        strength: 1,
        imported: false,
        createdAt: lensVisit.visitDate,
      } as unknown as Response);
    }

    const res = await service.recordObservation(
      {
        personId: PERSON_1_ID,
        sessionDate: '2026-11-24',
        sessionCode: 'S1',
        role: 'Waterer & checker',
        observerId: OBSERVER_A_ID,
        profileHidden: true,
        scores: { nat: 3 },
      },
      { now: new Date('2026-12-17T00:00:00Z') },
    );

    // Lens 78.4766... + 0.1 * (100 - 78.4766...) = 80.629 -> 80.6
    expect(round1(res.intelligence!.data.NATURALISTIC)).toBe(80.6);
    expect(res.intelligence!.meta.NATURALISTIC.clearCount12m).toBe(9);
    expect(res.intelligence!.meta.NATURALISTIC.band).toBe('GREEN');
  });

  it('stores evidence rows without moving scores under LEGACY_SUM and states so in the response body', async () => {
    const { db, service } = createHarness('LEGACY_SUM');
    db.intelligences.push({
      id: 'intel-existing',
      personId: PERSON_1_ID,
      data: { NATURALISTIC: 62 },
      meta: null,
    } as Intelligence);

    const res = await service.recordObservation(
      {
        personId: PERSON_1_ID,
        sessionDate: '2026-11-24',
        sessionCode: 'S1',
        role: 'Waterer & checker',
        observerId: OBSERVER_A_ID,
        profileHidden: true,
        scores: { nat: 3, intra: 2 },
      },
      { now: new Date('2026-12-17T00:00:00Z') },
    );

    expect(res.scoringModel).toBe('LEGACY_SUM');
    expect(res.scoresUpdated).toBe(false);
    expect(res.message).toMatch(/LEGACY_SUM/i);
    expect(res.message).toMatch(/not updated/i);
    expect(res.intelligence).toBeUndefined();

    // Evidence rows were persisted
    expect(db.visits).toHaveLength(1);
    expect(db.responses).toHaveLength(2);
    expect(db.responses[0].source).toBe('SESSION');

    // Intelligence score was NOT moved
    expect(db.intelligences[0].data.NATURALISTIC).toBe(62);
  });

  it('throws 404 NotFoundException when personId does not exist', async () => {
    const { service } = createHarness('EVIDENCE_STEP');
    await expect(
      service.recordObservation({
        personId: '99999999-9999-4999-8999-999999999999',
        sessionDate: '2026-11-24',
        sessionCode: 'S1',
        role: 'Waterer & checker',
        observerId: OBSERVER_A_ID,
        profileHidden: true,
        scores: { nat: 3 },
      }),
    ).rejects.toThrow(NotFoundException);
  });

  it('sets idStub/consentStub on visits and responses and blocks non-sample students while stubs are active', async () => {
    const { db, service } = createHarness('EVIDENCE_STEP');
    const prevEnv = process.env.ALLOW_STUBS_FOR_REAL_DATA;
    delete process.env.ALLOW_STUBS_FOR_REAL_DATA;
    try {
      await service.recordObservation(
        {
          personId: PERSON_1_ID,
          sessionDate: '2026-11-24',
          sessionCode: 'S1',
          role: 'Waterer & checker',
          observerId: OBSERVER_A_ID,
          profileHidden: true,
          scores: { nat: 3 },
        },
        { now: new Date('2026-11-24T10:00:00Z') },
      );

      expect(db.visits[0].idStub).toBe(true);
      expect(db.visits[0].consentStub).toBe(true);
      expect(db.responses[0].idStub).toBe(true);
      expect(db.responses[0].consentStub).toBe(true);

      await expect(
        service.recordObservation(
          {
            personId: PERSON_REAL_ID,
            sessionDate: '2026-11-24',
            sessionCode: 'S1',
            role: 'Waterer & checker',
            observerId: OBSERVER_A_ID,
            profileHidden: true,
            scores: { nat: 3 },
          },
          { now: new Date('2026-11-24T10:05:00Z') },
        ),
      ).rejects.toThrow(ForbiddenException);

      expect(db.visits).toHaveLength(1);
      expect(db.responses).toHaveLength(1);
    } finally {
      if (prevEnv === undefined) {
        delete process.env.ALLOW_STUBS_FOR_REAL_DATA;
      } else {
        process.env.ALLOW_STUBS_FOR_REAL_DATA = prevEnv;
      }
    }
  });
});

describe('TwinWorks rehearsal mapping pure helper', () => {
  it('maps outcome 1 -> 3, 0.5 -> 2, 0 -> null, and rejects invalid outcomes', () => {
    expect(mapRehearsalOutcomeToScore(1)).toBe(3);
    expect(mapRehearsalOutcomeToScore(0.5)).toBe(2);
    expect(mapRehearsalOutcomeToScore(0)).toBeNull();
    expect(mapRehearsalOutcomeToScore(null)).toBeNull();
    expect(mapRehearsalOutcomeToScore(undefined)).toBeNull();

    expect(() => mapRehearsalOutcomeToScore(2)).toThrow(RangeError);
    expect(() => mapRehearsalOutcomeToScore(-1)).toThrow(RangeError);
    expect(() => mapRehearsalOutcomeToScore(Number.NaN)).toThrow(RangeError);
    expect(() => mapRehearsalOutcomeToScore(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });

  it('filters role demands by performanceDemandMin (default 50) and maps to evidence events', () => {
    const roleDemand = { spa: 70, kin: 50, log: 49, nat: 80 };

    expect(mapRehearsalToObservationScores(1, roleDemand)).toEqual({ spa: 3, kin: 3, nat: 3 });
    expect(mapRehearsalToObservationScores(0.5, roleDemand)).toEqual({ spa: 2, kin: 2, nat: 2 });
    expect(mapRehearsalToObservationScores(0, roleDemand)).toBeNull();
    expect(mapRehearsalToObservationScores(1, { log: 40, lin: 20 })).toBeNull();

    const events1 = mapRehearsalToEvents(1, roleDemand);
    expect(events1).toHaveLength(3);
    expect(events1[0]).toEqual({
      intelligence: 'spa',
      score: 3,
      event: { target: 100, strength: 1, profileHidden: true },
    });

    const eventsHalfSeen = mapRehearsalToEvents(0.5, roleDemand, { profileHidden: false });
    expect(eventsHalfSeen).toHaveLength(3);
    expect(eventsHalfSeen[0].event).toEqual({
      target: 100,
      strength: 0.25,
      profileHidden: false,
    });

    expect(mapRehearsalToEvents(0, roleDemand)).toEqual([]);
  });
});

describe('Fairness report helper & admin-only endpoint (C4)', () => {
  it('computes mean observer scores per intelligence by shade and gender and flags groups with n < 5', () => {
    const records: FairnessObservationRecord[] = [
      // 5 distinct students with shade purpleHEAR & gender F on nat
      { personId: 'p1', intelligence: 'nat', score: 3, shade: 'purpleHEAR', gender: 'F' },
      { personId: 'p2', intelligence: 'nat', score: 2, shade: 'purpleHEAR', gender: 'F' },
      { personId: 'p3', intelligence: 'nat', score: 3, shade: 'purpleHEAR', gender: 'F' },
      { personId: 'p4', intelligence: 'nat', score: 2, shade: 'purpleHEAR', gender: 'F' },
      { personId: 'p5', intelligence: 'nat', score: 3, shade: 'purpleHEAR', gender: 'F' },
      // Only 2 students in purpleHEAR observed on kin -> intelligence cell flagged even though group has 5
      { personId: 'p1', intelligence: 'kin', score: 2, shade: 'purpleHEAR', gender: 'F' },
      { personId: 'p2', intelligence: 'kin', score: 1, shade: 'purpleHEAR', gender: 'F' },
      // 2 distinct students with purpleVISION & gender M -> group & cell flagged
      { personId: 'p6', intelligence: 'nat', score: 1, shade: 'purpleVISION', gender: 'M' },
      { personId: 'p7', intelligence: 'nat', score: 2, shade: 'purpleVISION', gender: 'M' },
      // Missing shade and gender -> excluded from respective groupings, counted in missing totals
      { personId: 'p8', intelligence: 'spa', score: 3, shade: null, gender: null },
    ];

    const report = buildFairnessReport(records);

    expect(report.smallGroupMin).toBe(5);
    expect(report.totalObservations).toBe(10);
    expect(report.totalStudents).toBe(8);
    expect(report.observationsWithoutShade).toBe(1);
    expect(report.observationsWithoutGender).toBe(1);

    // purpleHEAR has 5 distinct students -> group not flagged; nat (5 students) not flagged; kin (2 students) flagged
    expect(report.byShade.purpleHEAR.studentCount).toBe(5);
    expect(report.byShade.purpleHEAR.observationCount).toBe(7);
    expect(report.byShade.purpleHEAR.tooFewToCompare).toBe(false);
    expect(report.byShade.purpleHEAR.flag).toBeNull();
    expect(report.byShade.purpleHEAR.intelligences.nat).toEqual({
      meanScore: 2.6,
      count: 5,
      studentCount: 5,
      tooFewToCompare: false,
      flag: null,
    });
    expect(report.byShade.purpleHEAR.intelligences.kin).toEqual({
      meanScore: 1.5,
      count: 2,
      studentCount: 2,
      tooFewToCompare: true,
      flag: TOO_FEW_TO_COMPARE_FLAG,
    });

    // purpleVISION has 2 students -> flagged "too few to compare"
    expect(report.byShade.purpleVISION.studentCount).toBe(2);
    expect(report.byShade.purpleVISION.tooFewToCompare).toBe(true);
    expect(report.byShade.purpleVISION.flag).toBe('too few to compare');
    expect(report.byShade.purpleVISION.intelligences.nat?.meanScore).toBe(1.5);
    expect(report.byShade.purpleVISION.intelligences.nat?.flag).toBe('too few to compare');

    // Gender F (5 students) vs M (2 students)
    expect(report.byGender.F.tooFewToCompare).toBe(false);
    expect(report.byGender.M.tooFewToCompare).toBe(true);
    expect(report.byGender.M.flag).toBe('too few to compare');

    // No PII (personId) leaks into the report JSON
    expect(JSON.stringify(report)).not.toContain('p1');

    // Rejects NaN, Infinity, and out-of-range scores
    expect(() =>
      buildFairnessReport([{ personId: 'p1', intelligence: 'nat', score: Number.NaN }]),
    ).toThrow(RangeError);
    expect(() =>
      buildFairnessReport([
        { personId: 'p1', intelligence: 'nat', score: Number.POSITIVE_INFINITY },
      ]),
    ).toThrow(RangeError);
    expect(() => buildFairnessReport([{ personId: 'p1', intelligence: 'nat', score: 4 }])).toThrow(
      RangeError,
    );
  });

  it('supports URF Trajectory_Seed student shades array format and flags small groups', () => {
    const seed = JSON.parse(
      readFileSync(join(__dirname, '..', '..', 'data', 'seed', 'Trajectory_Seed.json'), 'utf8'),
    );
    const byCode = new Map<string, any>(seed.students.map((s: any) => [s.code, s]));
    const records: FairnessObservationRecord[] = [];
    for (const obs of [...seed.observations, ...seed.laterObservations]) {
      if (obs.source !== 'session') continue;
      const st = byCode.get(obs.code);
      for (const [k, score] of Object.entries(obs.scores)) {
        records.push({
          personId: st.code,
          intelligence: k as IntelligenceKey,
          score: Number(score),
          shades: st.shades,
          gender: st.gender,
        });
      }
    }

    const report = buildFairnessReport(records);
    expect(report.byGender.M.studentCount).toBeGreaterThanOrEqual(5);
    expect(report.byGender.M.tooFewToCompare).toBe(false);
    expect(report.byGender.F.studentCount).toBeGreaterThanOrEqual(5);
    expect(report.byGender.F.tooFewToCompare).toBe(false);
    // Each individual shade in the 12-student seed has at most 3 students -> flagged
    for (const summary of Object.values(report.byShade)) {
      expect(summary.studentCount).toBeLessThan(5);
      expect(summary.flag).toBe('too few to compare');
    }
  });

  it('loads stored SESSION observations with person shade/gender in SessionsService.getFairnessReport', async () => {
    const { service } = createHarness('EVIDENCE_STEP');
    const now = new Date('2026-12-17T00:00:00Z');

    await service.recordObservation(
      {
        personId: PERSON_1_ID,
        sessionDate: '2026-11-24',
        sessionCode: 'S1',
        role: 'Waterer & checker',
        observerId: OBSERVER_A_ID,
        profileHidden: true,
        scores: { nat: 3, intra: 2 },
      },
      { now },
    );
    await service.recordObservation(
      {
        personId: PERSON_2_ID,
        sessionDate: '2026-11-24',
        sessionCode: 'S1',
        role: 'Waterer & checker',
        observerId: OBSERVER_A_ID,
        profileHidden: true,
        scores: { nat: 1 },
      },
      { now },
    );

    const report = await service.getFairnessReport();
    expect(report.totalObservations).toBe(3);
    expect(report.byShade.purpleHEAR.intelligences.nat?.meanScore).toBe(3);
    expect(report.byShade.purpleHEAR.flag).toBe('too few to compare');
    expect(report.byShade.purpleVISION.intelligences.nat?.meanScore).toBe(1);
    expect(report.byGender.F.intelligences.intra?.meanScore).toBe(2);
    expect(report.byGender.M.intelligences.nat?.meanScore).toBe(1);
  });

  it('restricts GET /sessions/fairness to URF_ADMIN and POST /sessions/observations to URF_ADMIN/TEACHER/FACILITATOR', () => {
    const guard = new RolesGuard(new Reflector());
    const makeCtx = (handler: Function, role: string): ExecutionContext =>
      ({
        getHandler: () => handler,
        getClass: () => SessionsController,
        switchToHttp: () => ({
          getRequest: () => ({ user: { id: 'u1', role } }),
        }),
      }) as unknown as ExecutionContext;

    expect(
      guard.canActivate(makeCtx(SessionsController.prototype.getFairnessReport, 'URF_ADMIN')),
    ).toBe(true);
    expect(
      guard.canActivate(makeCtx(SessionsController.prototype.getFairnessReport, 'TEACHER')),
    ).toBe(false);
    expect(
      guard.canActivate(makeCtx(SessionsController.prototype.getFairnessReport, 'PARENT')),
    ).toBe(false);
    expect(
      guard.canActivate(makeCtx(SessionsController.prototype.getFairnessReport, 'STUDENT')),
    ).toBe(false);
    expect(
      guard.canActivate(makeCtx(SessionsController.prototype.getFairnessReport, 'EMPLOYER')),
    ).toBe(false);

    expect(
      guard.canActivate(makeCtx(SessionsController.prototype.recordObservation, 'URF_ADMIN')),
    ).toBe(true);
    expect(
      guard.canActivate(makeCtx(SessionsController.prototype.recordObservation, 'TEACHER')),
    ).toBe(true);
    expect(
      guard.canActivate(makeCtx(SessionsController.prototype.recordObservation, 'FACILITATOR')),
    ).toBe(true);
    expect(
      guard.canActivate(makeCtx(SessionsController.prototype.recordObservation, 'PARENT')),
    ).toBe(false);
    expect(
      guard.canActivate(makeCtx(SessionsController.prototype.recordObservation, 'STUDENT')),
    ).toBe(false);
    expect(
      guard.canActivate(makeCtx(SessionsController.prototype.recordObservation, 'EMPLOYER')),
    ).toBe(false);
  });
});
