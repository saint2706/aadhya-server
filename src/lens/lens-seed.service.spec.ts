import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { DataSource } from 'typeorm';
import { Activity } from '../entities/activity.entity';
import { Assessment } from '../entities/assessment.entity';
import { LENS_ASSESSMENT_CODE } from './lens.constants';
import { LensSeedService, type LensSeedData } from './lens-seed.service';

interface InMemoryStore {
  assessments: Assessment[];
  activities: Activity[];
}

function createMockDataSource(store: InMemoryStore) {
  let idSeq = 1;
  const nextId = (prefix: string) => `${prefix}-${idSeq++}`;

  const assessmentRepo = {
    findOne: jest.fn(async ({ where }: { where: Partial<Assessment> }) => {
      return (
        store.assessments.find((a) =>
          Object.entries(where).every(([k, v]) => (a as any)[k] === v),
        ) ?? null
      );
    }),
    create: jest.fn((data: Partial<Assessment>) => ({ ...data }) as Assessment),
    save: jest.fn(async (entity: Assessment) => {
      if (!entity.id) {
        const created = {
          ...entity,
          id: nextId('assess'),
          createdAt: new Date(),
          updatedAt: new Date(),
        } as Assessment;
        store.assessments.push(created);
        return created;
      }
      const idx = store.assessments.findIndex((a) => a.id === entity.id);
      if (idx >= 0) {
        store.assessments[idx] = { ...store.assessments[idx], ...entity };
        return store.assessments[idx];
      }
      store.assessments.push(entity);
      return entity;
    }),
  };

  const activityRepo = {
    find: jest.fn(async ({ where }: { where: Partial<Activity> }) => {
      return store.activities.filter((a) =>
        Object.entries(where).every(([k, v]) => (a as any)[k] === v),
      );
    }),
    create: jest.fn((data: Partial<Activity>) => ({ ...data }) as Activity),
    update: jest.fn(async (criteria: { id: string }, partial: Partial<Activity>) => {
      const target = store.activities.find((a) => a.id === criteria.id);
      if (target) {
        Object.assign(target, partial);
      }
      return { affected: target ? 1 : 0 };
    }),
    save: jest.fn(async (entities: Activity | Activity[]) => {
      const list = Array.isArray(entities) ? entities : [entities];
      const saved: Activity[] = [];
      for (const item of list) {
        if (!item.id) {
          const created = {
            ...item,
            id: nextId('act'),
            createdAt: new Date(),
            updatedAt: new Date(),
          } as Activity;
          store.activities.push(created);
          saved.push(created);
        } else {
          const idx = store.activities.findIndex((a) => a.id === item.id);
          if (idx >= 0) {
            store.activities[idx] = { ...store.activities[idx], ...item };
            saved.push(store.activities[idx]);
          } else {
            store.activities.push(item);
            saved.push(item);
          }
        }
      }
      return Array.isArray(entities) ? saved : saved[0];
    }),
    delete: jest.fn(),
    remove: jest.fn(),
  };

  const manager = {
    getRepository: jest.fn((entity: unknown) => {
      if (entity === Assessment) return assessmentRepo;
      if (entity === Activity) return activityRepo;
      throw new Error(`Unexpected repository requested: ${String(entity)}`);
    }),
  };

  const dataSource = {
    transaction: jest.fn(async <T>(work: (m: typeof manager) => Promise<T>): Promise<T> => {
      return work(manager);
    }),
  } as unknown as DataSource;

  return { dataSource, assessmentRepo, activityRepo, manager };
}

describe('LensSeedService', () => {
  it('first run seeds all 64 statements from src/data/seed/Lens_Seed.json with legacy-compatible metadata', async () => {
    const store: InMemoryStore = { assessments: [], activities: [] };
    const { dataSource, assessmentRepo, activityRepo } = createMockDataSource(store);
    const service = new LensSeedService(dataSource);

    const result = await service.seedFromFile();

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      assessmentId: expect.any(String),
      assessmentCode: LENS_ASSESSMENT_CODE,
      activeVersion: 1,
      created: 64,
      updated: 0,
      deactivated: 0,
      unchanged: 0,
      bumpedVersion: false,
    });

    expect(store.assessments).toHaveLength(1);
    expect(store.assessments[0].code).toBe(LENS_ASSESSMENT_CODE);
    expect(store.assessments[0].activeVersion).toBe(1);
    expect(store.activities).toHaveLength(64);

    // Check first item shape matches SeedMultipleIntelligencesActivities metadata + Lens options
    const first = store.activities.find((a) => a.itemKey === 'EBA_OBS_L_1')!;
    expect(first).toBeDefined();
    expect(first.type).toBe('MCQ');
    expect(first.domain).toBe('intelligence');
    expect(first.attribute).toBe('linguistic');
    expect(first.intelligence).toBe('lin');
    expect(first.assessmentKind).toBe('INTELLIGENCE');
    expect(first.version).toBe(1);
    expect(first.isActive).toBe(true);
    expect(first.contentHash).toMatch(/^[a-f0-9]{64}$/);
    expect(first.metadata.key).toBe('linguistic');
    expect(first.metadata.title).toContain('stories about animals');
    expect(first.metadata.options).toEqual([
      { value: 1, label: 'Completely agree', emoji: '😊', scoreAdjustment: 5, points: 5 },
      { value: 2, label: 'Somewhat agree', emoji: '🙂', scoreAdjustment: 2, points: 4 },
      { value: 3, label: 'Unsure', emoji: '😐', scoreAdjustment: 0, points: 3 },
      { value: 4, label: 'Somewhat disagree', emoji: '😕', scoreAdjustment: -2, points: 2 },
      { value: 5, label: 'Completely disagree', emoji: '😢', scoreAdjustment: -5, points: 0 },
    ]);

    // Check BK mapping uses canonical 'kin' and legacy attribute 'bodily-kinesthetic'
    const bk = store.activities.find((a) => a.itemKey === 'EBA_OBS_BK_1')!;
    expect(bk.intelligence).toBe('kin');
    expect(bk.attribute).toBe('bodily-kinesthetic');
    expect(assessmentRepo.save).toHaveBeenCalledTimes(1);
    expect(activityRepo.save).toHaveBeenCalledTimes(1);
  });

  it('idempotent rerun with unchanged file performs zero writes', async () => {
    const store: InMemoryStore = { assessments: [], activities: [] };
    const { dataSource, assessmentRepo, activityRepo } = createMockDataSource(store);
    const service = new LensSeedService(dataSource);

    await service.seedFromFile();
    assessmentRepo.save.mockClear();
    activityRepo.save.mockClear();
    activityRepo.update.mockClear();

    const rerun = await service.seedFromFile();

    expect(rerun).toEqual({
      assessmentId: store.assessments[0].id,
      assessmentCode: LENS_ASSESSMENT_CODE,
      activeVersion: 1,
      created: 0,
      updated: 0,
      deactivated: 0,
      unchanged: 64,
      bumpedVersion: false,
    });
    expect(assessmentRepo.save).not.toHaveBeenCalled();
    expect(activityRepo.save).not.toHaveBeenCalled();
    expect(activityRepo.update).not.toHaveBeenCalled();
    expect(store.activities).toHaveLength(64);
  });

  it('wording change inserts new version row, deactivates old row without editing its text, and bumps activeVersion', async () => {
    const store: InMemoryStore = { assessments: [], activities: [] };
    const { dataSource, activityRepo } = createMockDataSource(store);
    const service = new LensSeedService(dataSource);

    const originalSeed = service.readSeedFile();
    await service.seed(originalSeed);

    const oldRowBefore = store.activities.find((a) => a.itemKey === 'EBA_OBS_M_1')!;
    const oldText = oldRowBefore.metadata.title;
    const oldHash = oldRowBefore.contentHash;

    const modifiedSeed: LensSeedData = {
      ...originalSeed,
      items: originalSeed.items.map((item) =>
        item.itemKey === 'EBA_OBS_M_1'
          ? {
              ...item,
              text: 'The child hums, sings or keeps a steady beat while playing outdoors.',
            }
          : item,
      ),
    };

    const result = await service.seed(modifiedSeed);

    expect(result.updated).toBe(1);
    expect(result.unchanged).toBe(63);
    expect(result.created).toBe(0);
    expect(result.deactivated).toBe(0);
    expect(result.bumpedVersion).toBe(true);
    expect(result.activeVersion).toBe(2);
    expect(store.assessments[0].activeVersion).toBe(2);

    // Total rows = 64 original + 1 new version
    expect(store.activities).toHaveLength(65);
    expect(activityRepo.delete).not.toHaveBeenCalled();
    expect(activityRepo.remove).not.toHaveBeenCalled();

    const versionsOfM1 = store.activities.filter((a) => a.itemKey === 'EBA_OBS_M_1');
    expect(versionsOfM1).toHaveLength(2);

    const v1 = versionsOfM1.find((a) => a.version === 1)!;
    const v2 = versionsOfM1.find((a) => a.version === 2)!;

    expect(v1.isActive).toBe(false);
    expect(v1.metadata.title).toBe(oldText);
    expect(v1.contentHash).toBe(oldHash);

    expect(v2.isActive).toBe(true);
    expect(v2.metadata.title).toBe(
      'The child hums, sings or keeps a steady beat while playing outdoors.',
    );
    expect(v2.contentHash).not.toBe(oldHash);
  });

  it('removed item is marked isActive=false without deleting and bumps activeVersion', async () => {
    const store: InMemoryStore = { assessments: [], activities: [] };
    const { dataSource, activityRepo } = createMockDataSource(store);
    const service = new LensSeedService(dataSource);

    const originalSeed = service.readSeedFile();
    await service.seed(originalSeed);

    const trimmedSeed: LensSeedData = {
      ...originalSeed,
      items: originalSeed.items.filter((item) => item.itemKey !== 'EBA_OBS_N_1'),
    };

    const result = await service.seed(trimmedSeed);

    expect(result.deactivated).toBe(1);
    expect(result.unchanged).toBe(63);
    expect(result.bumpedVersion).toBe(true);
    expect(result.activeVersion).toBe(2);

    const removed = store.activities.find((a) => a.itemKey === 'EBA_OBS_N_1')!;
    expect(removed).toBeDefined();
    expect(removed.isActive).toBe(false);
    expect(store.activities.filter((a) => a.isActive)).toHaveLength(63);
    expect(activityRepo.delete).not.toHaveBeenCalled();
    expect(activityRepo.remove).not.toHaveBeenCalled();
  });

  it('rejects malformed seed files and invalid payloads with clear errors', async () => {
    const store: InMemoryStore = { assessments: [], activities: [] };
    const { dataSource } = createMockDataSource(store);
    const service = new LensSeedService(dataSource);

    // Invalid JSON file
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lens-seed-test-'));
    const badJsonPath = path.join(tmpDir, 'bad.json');
    fs.writeFileSync(badJsonPath, '{ not valid json', 'utf8');
    try {
      await expect(service.seedFromFile(badJsonPath)).rejects.toThrow(/Malformed Lens seed JSON/i);
      await expect(service.seedFromFile(path.join(tmpDir, 'missing.json'))).rejects.toThrow(
        /not found/i,
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }

    // Missing items
    await expect(
      service.seed({
        domains: [{ code: 'L', name: 'Linguistic' }],
        responseScale: [
          { code: 1, points: 5, label: 'A' },
          { code: 2, points: 4, label: 'B' },
          { code: 3, points: 3, label: 'C' },
          { code: 4, points: 2, label: 'D' },
          { code: 5, points: 0, label: 'E' },
        ],
        items: [],
      }),
    ).rejects.toThrow(/"items" must be a non-empty array/);

    // Invalid domainCode
    await expect(
      service.seed({
        domains: [{ code: 'L', name: 'Linguistic' }],
        responseScale: [
          { code: 1, points: 5, label: 'A' },
          { code: 2, points: 4, label: 'B' },
          { code: 3, points: 3, label: 'C' },
          { code: 4, points: 2, label: 'D' },
          { code: 5, points: 0, label: 'E' },
        ],
        items: [{ itemKey: 'K1', domainCode: 'BAD', displayOrder: 1, text: 'Hi' }],
      }),
    ).rejects.toThrow(/invalid domainCode "BAD"/);

    // Duplicate itemKey
    await expect(
      service.seed({
        domains: [{ code: 'L', name: 'Linguistic' }],
        responseScale: [
          { code: 1, points: 5, label: 'A' },
          { code: 2, points: 4, label: 'B' },
          { code: 3, points: 3, label: 'C' },
          { code: 4, points: 2, label: 'D' },
          { code: 5, points: 0, label: 'E' },
        ],
        items: [
          { itemKey: 'DUP', domainCode: 'L', displayOrder: 1, text: 'First' },
          { itemKey: 'DUP', domainCode: 'L', displayOrder: 2, text: 'Second' },
        ],
      }),
    ).rejects.toThrow(/duplicate itemKey "DUP"/);
  });
});
