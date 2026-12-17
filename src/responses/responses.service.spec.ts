import { ForbiddenException } from '@nestjs/common';
import type { DataSource, FindOperator } from 'typeorm';
import { Activity } from '../entities/activity.entity';
import { Assessment } from '../entities/assessment.entity';
import { Intelligence } from '../entities/intelligence.entity';
import { Person } from '../entities/person.entity';
import { Physical } from '../entities/physical.entity';
import { Response } from '../entities/response.entity';
import { Visit } from '../entities/visit.entity';
import { ConsentService } from '../project-o/consent.service';
import { IdentityService } from '../project-o/identity.service';
import { ProjectOStubGuardService } from '../project-o/project-o-guard.service';
import {
  DEFAULT_SCORING_SETTINGS,
  applyBatch,
  lensAnswerToEvent,
  type ScoringModel,
} from '../scoring';
import type { SettingsService } from '../settings/settings.service';
import { ResponsesService, VISIT_INACTIVITY_CLOSE_MS } from './responses.service';

const round1 = (value: number): number => Math.round(value * 10) / 10;

interface MockDb {
  people: Person[];
  assessments: Assessment[];
  activities: Activity[];
  visits: Visit[];
  responses: Response[];
  intelligences: Intelligence[];
  physicals: Physical[];
}

function matchesWhere<T extends Record<string, any>>(row: T, where: Record<string, any>): boolean {
  return Object.entries(where).every(([key, val]) => {
    if (val && typeof val === 'object' && '_type' in val) {
      const op = val as FindOperator<any>;
      if (op.type === 'isNull') {
        return row[key] === null || row[key] === undefined;
      }
      if (op.type === 'in') {
        return Array.isArray(op.value) && op.value.includes(row[key]);
      }
    }
    return row[key] === val;
  });
}

function createHarness(initialModel: ScoringModel = 'EVIDENCE_STEP') {
  const db: MockDb = {
    people: [
      { id: 'person-legacy', username: 'legacy', metadata: { sample: true } } as unknown as Person,
      {
        id: 'person-p09',
        username: 'P-09',
        metadata: { code: 'P-09', sample: true },
      } as unknown as Person,
      {
        id: 'person-1',
        username: 'P-01',
        metadata: { code: 'P-01', sample: true },
      } as unknown as Person,
      {
        id: 'person-phys',
        username: 'P-02',
        metadata: { code: 'P-02', sample: true },
      } as unknown as Person,
      {
        id: 'person-lock',
        username: 'P-03',
        metadata: { code: 'P-03', sample: true },
      } as unknown as Person,
      {
        id: 'person-replace',
        username: 'P-04',
        metadata: { code: 'P-04', sample: true },
      } as unknown as Person,
      {
        id: 'person-24h',
        username: 'P-05',
        metadata: { code: 'P-05', sample: true },
      } as unknown as Person,
      {
        id: 'person-autoclose',
        username: 'P-06',
        metadata: { code: 'P-06', sample: true },
      } as unknown as Person,
      { id: 'person-real', username: 'real-student-1', metadata: null } as unknown as Person,
    ],
    assessments: [],
    activities: [],
    visits: [],
    responses: [],
    intelligences: [],
    physicals: [],
  };

  let seq = 1;
  const nextId = (prefix: string) => `${prefix}-${seq++}`;
  let currentModel: ScoringModel = initialModel;
  const lockCalls: Array<{ entity: unknown; mode: string }> = [];

  const hydrateResponse = (r: Response): Response => ({
    ...r,
    activity: r.activityId
      ? (db.activities.find((a) => a.id === r.activityId) ?? r.activity ?? null)
      : null,
    visit: r.visitId ? (db.visits.find((v) => v.id === r.visitId) ?? r.visit ?? null) : null,
  });

  const personRepo = {
    findOne: jest.fn(
      async ({ where }: any) => db.people.find((p) => matchesWhere(p, where)) ?? null,
    ),
  };

  const assessmentRepo = {
    findOne: jest.fn(
      async ({ where }: any) => db.assessments.find((a) => matchesWhere(a, where)) ?? null,
    ),
  };

  const activityRepo = {
    findOne: jest.fn(async ({ where }: any) => {
      const found = db.activities.find((a) => matchesWhere(a, where)) ?? null;
      if (!found) return null;
      return {
        ...found,
        assessment:
          db.assessments.find((asmt) => asmt.id === found.assessmentId) ?? found.assessment,
      };
    }),
    find: jest.fn(async ({ where }: any) => db.activities.filter((a) => matchesWhere(a, where))),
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
    findOne: jest.fn(async ({ where, order }: any) => {
      const matches = db.responses.filter((r) => matchesWhere(r, where));
      if (order?.createdAt === 'DESC') {
        matches.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      }
      return matches[0] ? hydrateResponse(matches[0]) : null;
    }),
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
    create: jest.fn((data: Partial<Intelligence>) => ({ ...data }) as Intelligence),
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
    findOne: jest.fn(
      async ({ where }: any) => db.physicals.find((p) => matchesWhere(p, where)) ?? null,
    ),
    create: jest.fn((data: Partial<Physical>) => ({ ...data }) as Physical),
    save: jest.fn(async (entity: Physical) => {
      if (!entity.id) {
        const created = { ...entity, id: nextId('phys') } as Physical;
        db.physicals.push(created);
        return created;
      }
      const idx = db.physicals.findIndex((p) => p.id === entity.id);
      if (idx >= 0) {
        db.physicals[idx] = { ...db.physicals[idx], ...entity };
        return db.physicals[idx];
      }
      db.physicals.push(entity);
      return entity;
    }),
  };

  const createQueryBuilder = jest.fn((entityClass?: unknown) => {
    let targetEntity = entityClass;
    let lockMode: string | null = null;
    let personFilter: string | null = null;
    let insertValues: any = null;

    const qb = {
      setLock: jest.fn((mode: string) => {
        lockMode = mode;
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
        if (targetEntity === Physical) {
          if (!db.physicals.some((p) => p.personId === insertValues.personId)) {
            db.physicals.push({ id: nextId('phys'), ...insertValues });
          }
        } else if (targetEntity === Intelligence) {
          if (!db.intelligences.some((i) => i.personId === insertValues.personId)) {
            db.intelligences.push({ id: nextId('intel'), ...insertValues });
          }
        }
        return { raw: [], identifiers: [] };
      }),
    };

    void lockMode;
    return qb;
  });

  const manager = {
    getRepository: jest.fn((entity: unknown) => {
      if (entity === Person) return personRepo;
      if (entity === Activity) return activityRepo;
      if (entity === Assessment) return assessmentRepo;
      if (entity === Visit) return visitRepo;
      if (entity === Response) return responseRepo;
      if (entity === Intelligence) return intelligenceRepo;
      if (entity === Physical) return physicalRepo;
      throw new Error(`Unexpected repository: ${String(entity)}`);
    }),
    createQueryBuilder,
  };

  const dataSource = {
    transaction: jest.fn(
      async <T>(work: (m: typeof manager) => Promise<T>): Promise<T> => work(manager),
    ),
  } as unknown as DataSource;

  const settingsService = {
    get: jest.fn(async (key: string) => {
      if (key === 'scoring.model') return currentModel;
      if (key === 'lens.requireAll64') return true;
      return undefined;
    }),
    getScoringSettings: jest.fn(async () => ({
      ...DEFAULT_SCORING_SETTINGS,
      model: currentModel,
    })),
  } as unknown as SettingsService;

  const projectOGuard = new ProjectOStubGuardService(new IdentityService(), new ConsentService());

  const service = new ResponsesService(
    responseRepo as any,
    intelligenceRepo as any,
    physicalRepo as any,
    activityRepo as any,
    settingsService,
    dataSource,
    projectOGuard,
  );

  const seedLensAssessmentWithMusicalItems = (count = 8, extraNonMusicalCount = 0) => {
    const assessment = {
      id: 'assess-lens-1',
      code: 'LENS_PEHCHAN_64',
      name: 'Lens Pehchan 64',
      activeVersion: 1,
    } as Assessment;
    db.assessments.push(assessment);

    const options = [
      { value: 1, label: 'Completely agree', emoji: '😊', scoreAdjustment: 5, points: 5 },
      { value: 2, label: 'Somewhat agree', emoji: '🙂', scoreAdjustment: 2, points: 4 },
      { value: 3, label: 'Unsure', emoji: '😐', scoreAdjustment: 0, points: 3 },
      { value: 4, label: 'Somewhat disagree', emoji: '😕', scoreAdjustment: -2, points: 2 },
      { value: 5, label: 'Completely disagree', emoji: '😢', scoreAdjustment: -5, points: 0 },
    ];

    const musicalActivities: Activity[] = [];
    for (let i = 1; i <= count; i += 1) {
      const act = {
        id: `act-mus-${i}`,
        assessmentId: assessment.id,
        type: 'MCQ',
        domain: 'intelligence',
        attribute: 'musical',
        intelligence: 'mus',
        assessmentKind: 'INTELLIGENCE',
        itemKey: `EBA_OBS_M_${i}`,
        version: 1,
        isActive: true,
        metadata: { displayOrder: i, options },
      } as unknown as Activity;
      db.activities.push(act);
      musicalActivities.push(act);
    }

    for (let i = 1; i <= extraNonMusicalCount; i += 1) {
      db.activities.push({
        id: `act-spa-${i}`,
        assessmentId: assessment.id,
        type: 'MCQ',
        domain: 'intelligence',
        attribute: 'spatial',
        intelligence: 'spa',
        assessmentKind: 'INTELLIGENCE',
        itemKey: `EBA_OBS_S_${i}`,
        version: 1,
        isActive: true,
        metadata: { displayOrder: count + i, options },
      } as unknown as Activity);
    }

    return { assessment, musicalActivities };
  };

  return {
    db,
    service,
    dataSource,
    settingsService,
    lockCalls,
    setModel: (model: ScoringModel) => {
      currentModel = model;
    },
    seedLensAssessmentWithMusicalItems,
  };
}

describe('ResponsesService (B3 & B4)', () => {
  it('keeps LEGACY_SUM path completely unchanged (base 50 + scoreAdjustment, delta on re-answer)', async () => {
    const { service, db, dataSource, seedLensAssessmentWithMusicalItems } =
      createHarness('LEGACY_SUM');
    const { musicalActivities } = seedLensAssessmentWithMusicalItems(8);
    const personId = 'person-legacy';

    // Option 1 has scoreAdjustment = +5 -> 50 + 5 = 55
    const r1 = await service.submitAnswer(musicalActivities[0].id, 1, personId);
    expect(r1.scores.musical).toBe(55);
    expect(r1.intelligences?.musical).toBe(55);
    expect(db.visits).toHaveLength(0);
    expect(dataSource.transaction).not.toHaveBeenCalled();

    // Change answer on same activity to Option 4 (scoreAdjustment = -2) -> delta = -7 -> 48
    const r2 = await service.submitAnswer(musicalActivities[0].id, 4, personId);
    expect(r2.scores.musical).toBe(48);
    expect(db.responses).toHaveLength(1);
  });

  it('reproduces P-09 Musical sequence (live 55.0, 59.5, 61.5 and multi-visit 73.4, 77.2, 66.8, 37.6)', async () => {
    const { service, db, seedLensAssessmentWithMusicalItems } = createHarness('EVIDENCE_STEP');
    // 8 musical + 1 extra spatial statement so partial visits stay open until 24h elapses
    const { musicalActivities } = seedLensAssessmentWithMusicalItems(8, 1);
    const personId = 'person-p09';

    // Visit 1 (partial): [1, 1, 2] -> live scores 55.0, 59.5, 61.5
    const t1 = new Date('2026-01-10T10:00:00Z');
    const v1a1 = await service.submitAnswer(musicalActivities[0].id, 1, personId, 5, {
      respondentRole: 'TEACHER',
      now: new Date(t1.getTime()),
    });
    expect(round1(v1a1.scores.MUSICAL)).toBe(55.0);
    expect(v1a1.visitClosed).toBe(false);
    expect(v1a1.meta?.MUSICAL.clearCount12m).toBe(1);
    expect(v1a1.meta?.MUSICAL.band).toBe('UNDER_RESEARCH');

    const v1a2 = await service.submitAnswer(musicalActivities[1].id, 1, personId, 5, {
      respondentRole: 'TEACHER',
      now: new Date(t1.getTime() + 60_000),
    });
    expect(round1(v1a2.scores.MUSICAL)).toBe(59.5);
    expect(v1a2.visitId).toBe(v1a1.visitId);

    const v1a3 = await service.submitAnswer(musicalActivities[2].id, 2, personId, 5, {
      respondentRole: 'TEACHER',
      now: new Date(t1.getTime() + 120_000),
    });
    expect(round1(v1a3.scores.MUSICAL)).toBe(61.5);
    expect(v1a3.visitId).toBe(v1a1.visitId);

    // Visit 2 (>24h later): [1, 3, 1, 2, 1] -> 73.4
    const t2 = new Date('2026-01-12T10:00:00Z');
    const v2Codes = [1, 3, 1, 2, 1];
    let lastResult = v1a3;
    for (let i = 0; i < v2Codes.length; i += 1) {
      lastResult = await service.submitAnswer(
        musicalActivities[3 + i].id,
        v2Codes[i],
        personId,
        5,
        {
          respondentRole: 'TEACHER',
          now: new Date(t2.getTime() + i * 60_000),
        },
      );
    }
    expect(round1(lastResult.scores.MUSICAL)).toBe(73.4);
    expect(lastResult.meta?.MUSICAL.band).toBe('GREEN');
    expect(db.visits).toHaveLength(2);
    expect(db.visits[0].closedAt).not.toBeNull();

    // Visit 3 (parent, later): [3, 3, 3, 3, 3, 3, 1, 2] -> 77.2
    const t3 = new Date('2026-02-01T10:00:00Z');
    const v3Codes = [3, 3, 3, 3, 3, 3, 1, 2];
    for (let i = 0; i < v3Codes.length; i += 1) {
      lastResult = await service.submitAnswer(musicalActivities[i].id, v3Codes[i], personId, 5, {
        respondentRole: 'PARENT',
        now: new Date(t3.getTime() + i * 60_000),
      });
    }
    expect(round1(lastResult.scores.MUSICAL)).toBe(77.2);

    // Visit 4: [2, 2, 3, 4, 4, 5, 3, 2] -> 66.8
    const t4 = new Date('2026-06-01T10:00:00Z');
    const v4Codes = [2, 2, 3, 4, 4, 5, 3, 2];
    for (let i = 0; i < v4Codes.length; i += 1) {
      lastResult = await service.submitAnswer(musicalActivities[i].id, v4Codes[i], personId, 5, {
        respondentRole: 'TEACHER',
        now: new Date(t4.getTime() + i * 60_000),
      });
    }
    expect(round1(lastResult.scores.MUSICAL)).toBe(66.8);

    // Visit 5: [4, 5, 5, 4, 3, 5, 4, 5] -> 37.6
    const t5 = new Date('2026-10-01T10:00:00Z');
    const v5Codes = [4, 5, 5, 4, 3, 5, 4, 5];
    for (let i = 0; i < v5Codes.length; i += 1) {
      lastResult = await service.submitAnswer(musicalActivities[i].id, v5Codes[i], personId, 5, {
        respondentRole: 'TEACHER',
        now: new Date(t5.getTime() + i * 60_000),
      });
    }
    expect(round1(lastResult.scores.MUSICAL)).toBe(37.6);
    expect(lastResult.meta?.MUSICAL.band).toBe('LIGHT_RED');

    // Verify exact match against pure engine
    let pureScore = 50;
    for (const seq of [[1, 1, 2], v2Codes, v3Codes, v4Codes, v5Codes]) {
      pureScore = applyBatch(
        pureScore,
        seq.map((c) => lensAnswerToEvent(c)),
      );
    }
    expect(lastResult.scores.MUSICAL).toBeCloseTo(pureScore, 10);
  });

  it('replaces an answer inside an open visit without double counting, while keeping distinct respondent roles separate', async () => {
    const { service, db, seedLensAssessmentWithMusicalItems } = createHarness('EVIDENCE_STEP');
    const { musicalActivities } = seedLensAssessmentWithMusicalItems(8, 1);
    const personId = 'person-replace';
    const t = new Date('2026-05-01T10:00:00Z');

    // Teacher answers code 1 -> 55.0
    const first = await service.submitAnswer(musicalActivities[0].id, 1, personId, 10, {
      respondentRole: 'TEACHER',
      now: t,
    });
    expect(round1(first.scores.MUSICAL)).toBe(55.0);
    expect(db.responses).toHaveLength(1);

    // Teacher changes mind on SAME activity inside open visit -> code 5 -> 45.0 (NOT 50.0!)
    const changed = await service.submitAnswer(musicalActivities[0].id, 5, personId, 12, {
      respondentRole: 'TEACHER',
      now: new Date(t.getTime() + 60_000),
    });
    expect(round1(changed.scores.MUSICAL)).toBe(45.0);
    expect(db.responses).toHaveLength(1);
    expect(db.responses[0].answerCode).toBe(5);
    expect(db.responses[0].target).toBe(0);
    expect(db.responses[0].strength).toBe(1);

    // Parent answers SAME activity in SAME open visit with code 1 -> batch of [code5, code1] -> 50.0
    const withParent = await service.submitAnswer(musicalActivities[0].id, 1, personId, 8, {
      respondentRole: 'PARENT',
      now: new Date(t.getTime() + 120_000),
    });
    expect(round1(withParent.scores.MUSICAL)).toBe(50.0);
    expect(db.responses).toHaveLength(2);
    expect(db.visits[0].respondentRoles).toEqual(['TEACHER', 'PARENT']);
  });

  it('closes visit after 24 h of inactivity and opens a new visit capturing scoreAtVisitStart', async () => {
    const { service, db, seedLensAssessmentWithMusicalItems } = createHarness('EVIDENCE_STEP');
    const { musicalActivities } = seedLensAssessmentWithMusicalItems(8, 1);
    const personId = 'person-24h';

    const t0 = new Date('2026-03-01T08:00:00Z');
    const r1 = await service.submitAnswer(musicalActivities[0].id, 1, personId, 5, {
      respondentRole: 'TEACHER',
      now: t0,
    });
    expect(round1(r1.scores.MUSICAL)).toBe(55.0);
    expect(db.visits).toHaveLength(1);
    expect(db.visits[0].closedAt).toBeNull();

    // 23h 59m later -> STILL SAME VISIT
    const r2 = await service.submitAnswer(musicalActivities[1].id, 1, personId, 5, {
      respondentRole: 'TEACHER',
      now: new Date(t0.getTime() + VISIT_INACTIVITY_CLOSE_MS - 60_000),
    });
    expect(r2.visitId).toBe(r1.visitId);
    expect(db.visits).toHaveLength(1);
    expect(round1(r2.scores.MUSICAL)).toBe(59.5);

    // 24h after last answer -> closes visit 1 and opens visit 2 with scoreAtVisitStart.mus = 59.5
    const r3 = await service.submitAnswer(musicalActivities[2].id, 1, personId, 5, {
      respondentRole: 'TEACHER',
      now: new Date(t0.getTime() + 2 * VISIT_INACTIVITY_CLOSE_MS),
    });
    expect(r3.visitId).not.toBe(r1.visitId);
    expect(db.visits).toHaveLength(2);
    expect(db.visits[0].closedAt).not.toBeNull();
    expect(db.visits[1].scoreAtVisitStart.mus).toBeCloseTo(59.5, 6);
    // 59.5 + 0.1 * (100 - 59.5) = 63.55
    expect(r3.scores.MUSICAL).toBeCloseTo(63.55, 6);
  });

  it('auto-closes visit when all active statements are answered and opens a new visit on next answer', async () => {
    const { service, db, seedLensAssessmentWithMusicalItems } = createHarness('EVIDENCE_STEP');
    const { musicalActivities } = seedLensAssessmentWithMusicalItems(2, 0);
    const personId = 'person-autoclose';
    const t = new Date('2026-04-01T10:00:00Z');

    const r1 = await service.submitAnswer(musicalActivities[0].id, 1, personId, 5, { now: t });
    expect(r1.visitClosed).toBe(false);

    const r2 = await service.submitAnswer(musicalActivities[1].id, 1, personId, 5, {
      now: new Date(t.getTime() + 10_000),
    });
    expect(r2.visitClosed).toBe(true);
    expect(db.visits[0].closedAt).not.toBeNull();

    // Next answer immediately opens a NEW visit
    const r3 = await service.submitAnswer(musicalActivities[0].id, 1, personId, 5, {
      now: new Date(t.getTime() + 20_000),
    });
    expect(r3.visitId).not.toBe(r1.visitId);
    expect(db.visits).toHaveLength(2);
  });

  it('applies the same evidence-step engine to physical activities on the physical table', async () => {
    const { service, db } = createHarness('EVIDENCE_STEP');
    const assessment = { id: 'assess-phys', name: 'Physical', activeVersion: 1 } as Assessment;
    db.assessments.push(assessment);
    const visionAct = {
      id: 'act-vision-1',
      assessmentId: assessment.id,
      type: 'MCQ',
      domain: 'physical',
      attribute: 'vision',
      assessmentKind: 'PHYSICAL',
      version: 1,
      isActive: true,
      metadata: {
        options: [
          { value: 1, label: 'Completely agree', scoreAdjustment: 5 },
          { value: 5, label: 'Completely disagree', scoreAdjustment: -5 },
        ],
      },
    } as unknown as Activity;
    db.activities.push(visionAct);

    const res = await service.submitAnswer(visionAct.id, 1, 'person-phys', 4, {
      now: new Date('2026-07-01T10:00:00Z'),
    });

    expect(res.domain).toBe('physical');
    expect(res.scores.vision).toBeCloseTo(55.0, 6);
    expect(res.meta?.vision.clearCount12m).toBe(1);
    expect(res.meta?.vision.band).toBe('UNDER_RESEARCH');
    expect(db.physicals).toHaveLength(1);
    expect(db.intelligences).toHaveLength(0);
  });

  it('runs evidence-step updates inside a transaction with a SELECT ... FOR UPDATE row lock', async () => {
    const { service, dataSource, lockCalls, seedLensAssessmentWithMusicalItems } =
      createHarness('EVIDENCE_STEP');
    const { musicalActivities } = seedLensAssessmentWithMusicalItems(8);

    await service.submitAnswer(musicalActivities[0].id, 1, 'person-lock', 3, {
      now: new Date('2026-08-01T10:00:00Z'),
    });

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(lockCalls.some((c) => c.entity === Intelligence && c.mode === 'pessimistic_write')).toBe(
      true,
    );
  });

  it('sets idStub and consentStub on visits and responses, and blocks non-sample students while stubs are active', async () => {
    const { service, db, seedLensAssessmentWithMusicalItems } = createHarness('EVIDENCE_STEP');
    const { musicalActivities } = seedLensAssessmentWithMusicalItems(8);

    const prevEnv = process.env.ALLOW_STUBS_FOR_REAL_DATA;
    delete process.env.ALLOW_STUBS_FOR_REAL_DATA;
    try {
      await service.submitAnswer(musicalActivities[0].id, 1, 'person-p09', 5, {
        respondentRole: 'TEACHER',
        now: new Date('2026-09-01T10:00:00Z'),
      });

      expect(db.visits).toHaveLength(1);
      expect(db.visits[0].idStub).toBe(true);
      expect(db.visits[0].consentStub).toBe(true);
      expect(db.responses).toHaveLength(1);
      expect(db.responses[0].idStub).toBe(true);
      expect(db.responses[0].consentStub).toBe(true);

      await expect(
        service.submitAnswer(musicalActivities[0].id, 1, 'person-real', 5, {
          respondentRole: 'TEACHER',
          now: new Date('2026-09-01T10:05:00Z'),
        }),
      ).rejects.toThrow(ForbiddenException);

      // Blocked write created no additional visits or responses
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
