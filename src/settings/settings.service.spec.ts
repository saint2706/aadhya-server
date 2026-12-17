import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Setting } from '../entities/setting.entity';
import { DEFAULT_SCORING_SETTINGS } from '../scoring';
import { DEFAULT_SETTINGS_VALUES, SETTINGS_KEYS } from './settings.schema';
import { SettingsService } from './settings.service';

describe('SettingsService', () => {
  let service: SettingsService;
  let store: Map<string, Setting>;

  const queryBuilderMock = {
    insert: jest.fn().mockReturnThis(),
    into: jest.fn().mockReturnThis(),
    values: jest.fn().mockReturnThis(),
    orIgnore: jest.fn().mockReturnThis(),
    execute: jest.fn(),
  };

  const mockRepository = {
    findOne: jest.fn(),
    find: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    createQueryBuilder: jest.fn(() => queryBuilderMock),
  };

  beforeEach(async () => {
    store = new Map<string, Setting>();
    jest.clearAllMocks();

    mockRepository.findOne.mockImplementation(
      async ({ where: { key } }: { where: { key: string } }) => {
        return store.get(key) ?? null;
      },
    );

    mockRepository.find.mockImplementation(async () => Array.from(store.values()));

    mockRepository.create.mockImplementation((partial: Partial<Setting>) => ({
      key: partial.key ?? '',
      value: partial.value,
      updatedBy: partial.updatedBy ?? null,
      effectiveFrom: partial.effectiveFrom ?? new Date(),
      updatedAt: new Date(),
    }));

    mockRepository.save.mockImplementation(async (entity: Setting) => {
      store.set(entity.key, entity);
      return entity;
    });

    queryBuilderMock.execute.mockImplementation(async () => {
      const insertedRows = queryBuilderMock.values.mock.calls.at(-1)?.[0] as Array<{
        key: string;
        value: unknown;
      }>;
      for (const row of insertedRows ?? []) {
        if (!store.has(row.key)) {
          store.set(row.key, {
            key: row.key,
            value: row.value,
            updatedBy: null,
            effectiveFrom: new Date(),
            updatedAt: new Date(),
          });
        }
      }
      return { identifiers: [] };
    });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SettingsService,
        {
          provide: getRepositoryToken(Setting),
          useValue: mockRepository,
        },
      ],
    }).compile();

    service = module.get<SettingsService>(SettingsService);
  });

  describe('typed defaults and fallback', () => {
    it('falls back to section-2 defaults when DB has no rows', async () => {
      expect(await service.get('scoring.model')).toBe('LEGACY_SUM');
      expect(await service.get('lens.requireAll64')).toBe(true);
      expect(await service.get('scoring.stepRate')).toBe(0.1);
      expect(await service.get('scoring.start')).toBe(50);
      expect(await service.get('scoring.cap')).toBe(95);
      expect(await service.get('scoring.floor')).toBe(5);
      expect(await service.get('scoring.partialStrength')).toBe(0.5);
      expect(await service.get('scoring.profileSeenMultiplier')).toBe(0.5);
      expect(await service.get('scoring.zeroScoreStrength')).toBe(0.5);
      expect(await service.get('scoring.minClearForBand')).toBe(5);
      expect(await service.get('scoring.clearWindowDays')).toBe(365);
      expect(await service.get('scoring.recheckAfterDays')).toBe(182);
      expect(await service.get('scoring.bands')).toEqual({ GREEN: 70, YELLOW: 50, LIGHT_RED: 30 });
      expect(await service.get('scoring.respondentWeight')).toEqual({
        TEACHER: 1,
        PARENT: 1,
        FACILITATOR: 1,
        STUDENT: 1,
      });
    });

    it('returns stored values over defaults and exposes full ScoringSettings', async () => {
      store.set('scoring.model', {
        key: 'scoring.model',
        value: 'EVIDENCE_STEP',
        updatedBy: null,
        effectiveFrom: new Date(),
        updatedAt: new Date(),
      });
      store.set('scoring.stepRate', {
        key: 'scoring.stepRate',
        value: 0.2,
        updatedBy: null,
        effectiveFrom: new Date(),
        updatedAt: new Date(),
      });

      const scoring = await service.getScoringSettings();
      expect(scoring).toEqual({
        ...DEFAULT_SCORING_SETTINGS,
        model: 'EVIDENCE_STEP',
        stepRate: 0.2,
      });
    });
  });

  describe('in-memory cache and invalidation on write', () => {
    it('caches reads and invalidates cache entry when set() writes a new value', async () => {
      const first = await service.get('scoring.stepRate');
      const second = await service.get('scoring.stepRate');
      expect(first).toBe(0.1);
      expect(second).toBe(0.1);
      expect(mockRepository.findOne).toHaveBeenCalledTimes(1);

      const adminId = '00000000-0000-4000-8000-000000000001';
      const effectiveFrom = new Date('2026-12-17T00:00:00Z');
      const saved = await service.set('scoring.stepRate', 0.25, {
        updatedBy: adminId,
        effectiveFrom,
      });
      expect(saved.updatedBy).toBe(adminId);
      expect(saved.effectiveFrom).toEqual(effectiveFrom);

      // Next get() must re-query repository because cache was invalidated on write
      const afterWrite = await service.get('scoring.stepRate');
      expect(afterWrite).toBe(0.25);
      expect(mockRepository.findOne).toHaveBeenCalledTimes(2);

      // Subsequent read uses refreshed cache
      const cachedAgain = await service.get('scoring.stepRate');
      expect(cachedAgain).toBe(0.25);
      expect(mockRepository.findOne).toHaveBeenCalledTimes(2);
    });

    it('clones object settings so caller mutations do not pollute cache', async () => {
      const bands = await service.get('scoring.bands');
      bands.GREEN = 99;
      const freshBands = await service.get('scoring.bands');
      expect(freshBands.GREEN).toBe(70);
    });
  });

  describe('range and type validation on set()', () => {
    it('accepts valid boundary values', async () => {
      await expect(service.set('scoring.model', 'EVIDENCE_STEP')).resolves.toBeDefined();
      await expect(service.set('scoring.stepRate', 0.01)).resolves.toBeDefined();
      await expect(service.set('scoring.stepRate', 0.5)).resolves.toBeDefined();
      await expect(service.set('scoring.start', 0)).resolves.toBeDefined();
      await expect(service.set('scoring.start', 100)).resolves.toBeDefined();
      await expect(service.set('scoring.cap', 90)).resolves.toBeDefined();
      await expect(service.set('scoring.floor', 10)).resolves.toBeDefined();
      await expect(service.set('scoring.partialStrength', 1)).resolves.toBeDefined();
      await expect(service.set('scoring.profileSeenMultiplier', 0)).resolves.toBeDefined();
      await expect(service.set('scoring.zeroScoreStrength', 0)).resolves.toBeDefined();
      await expect(service.set('scoring.minClearForBand', 0)).resolves.toBeDefined();
      await expect(service.set('scoring.clearWindowDays', 1)).resolves.toBeDefined();
      await expect(service.set('scoring.recheckAfterDays', 90)).resolves.toBeDefined();
      await expect(
        service.set('scoring.bands', { GREEN: 75, YELLOW: 55, LIGHT_RED: 35 }),
      ).resolves.toBeDefined();
      await expect(
        service.set('scoring.respondentWeight', {
          TEACHER: 2,
          PARENT: 0.75,
          FACILITATOR: 1.5,
          STUDENT: 0.1,
        }),
      ).resolves.toBeDefined();
      await expect(service.set('lens.requireAll64', false)).resolves.toBeDefined();
    });

    it('rejects out-of-range, non-finite, wrong-type, and cross-invalid values', async () => {
      await expect(service.set('unknown.key' as any, 1 as any)).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.set('scoring.model', 'INVALID' as any)).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.set('scoring.stepRate', 0.005)).rejects.toThrow(BadRequestException);
      await expect(service.set('scoring.stepRate', 0.6)).rejects.toThrow(BadRequestException);
      await expect(service.set('scoring.stepRate', Number.NaN)).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.set('scoring.stepRate', Number.POSITIVE_INFINITY)).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.set('scoring.start', -1)).rejects.toThrow(BadRequestException);
      await expect(service.set('scoring.start', 101)).rejects.toThrow(BadRequestException);
      await expect(service.set('scoring.cap', 5)).rejects.toThrow(BadRequestException);
      await expect(service.set('scoring.floor', 95)).rejects.toThrow(BadRequestException);
      await expect(service.set('scoring.partialStrength', 0)).rejects.toThrow(BadRequestException);
      await expect(service.set('scoring.partialStrength', 1.2)).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.set('scoring.profileSeenMultiplier', -0.1)).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.set('scoring.zeroScoreStrength', 1.1)).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.set('scoring.minClearForBand', -1)).rejects.toThrow(BadRequestException);
      await expect(service.set('scoring.minClearForBand', 2.5)).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.set('scoring.clearWindowDays', 0)).rejects.toThrow(BadRequestException);
      await expect(service.set('scoring.recheckAfterDays', 0)).rejects.toThrow(BadRequestException);
      await expect(
        service.set('scoring.bands', { GREEN: 50, YELLOW: 50, LIGHT_RED: 30 }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.set('scoring.respondentWeight', {
          TEACHER: 0,
          PARENT: 1,
          FACILITATOR: 1,
          STUDENT: 1,
        }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.set('scoring.respondentWeight', {
          TEACHER: 0.09,
          PARENT: 1,
          FACILITATOR: 1,
          STUDENT: 1,
        }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.set('scoring.respondentWeight', {
          TEACHER: 2.01,
          PARENT: 1,
          FACILITATOR: 1,
          STUDENT: 1,
        }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.set('scoring.respondentWeight', {
          TEACHER: 1,
          PARENT: 1,
          FACILITATOR: 1,
        } as any),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.set('scoring.respondentWeight', {
          TEACHER: 1,
          PARENT: 1,
          FACILITATOR: 1,
          STUDENT: 1,
          EXTRA: 1,
        } as any),
      ).rejects.toThrow(BadRequestException);
      await expect(service.set('lens.requireAll64', 'true' as any)).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('idempotent seeding', () => {
    it('seeds all section-2 defaults with ON CONFLICT DO NOTHING without overwriting existing values', async () => {
      await service.set('scoring.model', 'EVIDENCE_STEP');
      await service.seedDefaults();

      expect(queryBuilderMock.orIgnore).toHaveBeenCalledTimes(1);
      expect(store.size).toBe(SETTINGS_KEYS.length);
      // Preserves existing custom value
      expect(await service.get('scoring.model')).toBe('EVIDENCE_STEP');
      // Seeds missing defaults
      expect(await service.get('lens.requireAll64')).toBe(
        DEFAULT_SETTINGS_VALUES['lens.requireAll64'],
      );
    });
  });
});
