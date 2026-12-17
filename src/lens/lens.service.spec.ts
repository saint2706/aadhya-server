import { UnprocessableEntityException } from '@nestjs/common';
import { filterActiveActivitiesForVersion } from '../activities/active-activities.helper';
import { Activity } from '../entities/activity.entity';
import { Assessment } from '../entities/assessment.entity';
import { Intelligence } from '../entities/intelligence.entity';
import { Response } from '../entities/response.entity';
import { DEFAULT_SCORING_SETTINGS, type ScoringModel } from '../scoring';
import type { SettingsService } from '../settings/settings.service';
import { LENS_ASSESSMENT_CODE } from './lens.constants';
import { LensService } from './lens.service';

describe('LensService & active-version question filtering', () => {
  const buildService = (opts: {
    model: ScoringModel;
    requireAll64: boolean;
    activities: Activity[];
    responses: Response[];
    intelligence?: Intelligence | null;
    activeVersion?: number;
  }) => {
    const assessment = {
      id: 'assess-lens',
      code: LENS_ASSESSMENT_CODE,
      name: 'Lens Pehchan 64',
      activeVersion: opts.activeVersion ?? 1,
    } as Assessment;

    const assessmentRepo = {
      findOne: jest.fn(async () => assessment),
    };
    const activityRepo = {
      find: jest.fn(async () => opts.activities.filter((a) => a.isActive)),
    };
    const responseRepo = {
      find: jest.fn(async () => opts.responses),
    };
    const intelligenceRepo = {
      findOne: jest.fn(async () => opts.intelligence ?? null),
    };
    const settingsService = {
      get: jest.fn(async (key: string) => {
        if (key === 'lens.requireAll64') return opts.requireAll64;
        if (key === 'scoring.model') return opts.model;
        return undefined;
      }),
      getScoringSettings: jest.fn(async () => ({
        ...DEFAULT_SCORING_SETTINGS,
        model: opts.model,
      })),
    } as unknown as SettingsService;

    return new LensService(
      assessmentRepo as any,
      activityRepo as any,
      responseRepo as any,
      intelligenceRepo as any,
      settingsService,
    );
  };

  const makeActivities = (count: number): Activity[] =>
    Array.from({ length: count }, (_, i) => ({
      id: `act-${i + 1}`,
      assessmentId: 'assess-lens',
      itemKey: `ITEM_${i + 1}`,
      version: 1,
      isActive: true,
      metadata: { displayOrder: i + 1 },
    })) as unknown as Activity[];

  it('returns HTTP 422 in LEGACY_SUM mode when lens.requireAll64 is true and not all active statements are answered', async () => {
    const activities = makeActivities(64);
    const partialResponses = activities.slice(0, 63).map(
      (a, idx) =>
        ({
          id: `r-${idx}`,
          personId: 'p1',
          activityId: a.id,
          kind: 'ANSWER',
        }) as Response,
    );

    const service = buildService({
      model: 'LEGACY_SUM',
      requireAll64: true,
      activities,
      responses: partialResponses,
    });

    await expect(service.getReport('p1')).rejects.toThrow(UnprocessableEntityException);
  });

  it('returns 200 in LEGACY_SUM mode once all active statements are answered (or when requireAll64 is false)', async () => {
    const activities = makeActivities(4);
    const fullResponses = activities.map(
      (a, idx) =>
        ({
          id: `r-${idx}`,
          personId: 'p1',
          activityId: a.id,
          kind: 'ANSWER',
        }) as Response,
    );

    const completeSvc = buildService({
      model: 'LEGACY_SUM',
      requireAll64: true,
      activities,
      responses: fullResponses,
      intelligence: {
        personId: 'p1',
        data: { musical: 65 },
        meta: null,
      } as unknown as Intelligence,
    });

    const report = await completeSvc.getReport('p1');
    expect(report.isComplete).toBe(true);
    expect(report.answeredCount).toBe(4);
    expect(report.domains.find((d) => d.key === 'mus')?.score).toBe(65);

    const relaxedSvc = buildService({
      model: 'LEGACY_SUM',
      requireAll64: false,
      activities,
      responses: [],
    });
    const relaxedReport = await relaxedSvc.getReport('p1');
    expect(relaxedReport.isComplete).toBe(false);
    expect(relaxedReport.answeredCount).toBe(0);
  });

  it('allows partial answers in EVIDENCE_STEP mode and hides UNDER_RESEARCH scores from non-URF admins', async () => {
    const activities = makeActivities(64);
    const service = buildService({
      model: 'EVIDENCE_STEP',
      requireAll64: true,
      activities,
      responses: [{ id: 'r-1', personId: 'p1', activityId: 'act-1', kind: 'ANSWER' } as Response],
      intelligence: {
        personId: 'p1',
        data: { MUSICAL: 61.5, SPATIAL: 76.0 },
        meta: {
          MUSICAL: {
            clearCount12m: 3,
            lastEvidenceAt: '2026-12-10T00:00:00.000Z',
            band: 'UNDER_RESEARCH',
            reCheckDue: false,
          },
          SPATIAL: {
            clearCount12m: 8,
            lastEvidenceAt: '2026-12-10T00:00:00.000Z',
            band: 'GREEN',
            reCheckDue: false,
          },
        },
      } as unknown as Intelligence,
    });

    const teacherReport = await service.getReport('p1', { viewerRole: 'TEACHER' });
    expect(teacherReport.scoringModel).toBe('EVIDENCE_STEP');
    expect(teacherReport.domains.find((d) => d.key === 'mus')?.band).toBe('UNDER_RESEARCH');
    expect(teacherReport.domains.find((d) => d.key === 'mus')?.score).toBeNull();
    expect(teacherReport.domains.find((d) => d.key === 'spa')?.score).toBe(76.0);

    const adminReport = await service.getReport('p1', { viewerRole: 'URF_ADMIN' });
    expect(adminReport.domains.find((d) => d.key === 'mus')?.score).toBe(61.5);
  });

  it('filterActiveActivitiesForVersion returns only isActive rows up to activeVersion in displayOrder', () => {
    const rows = [
      { id: 'a1-v1', itemKey: 'K1', version: 1, isActive: false, metadata: { displayOrder: 1 } },
      { id: 'a1-v2', itemKey: 'K1', version: 2, isActive: true, metadata: { displayOrder: 1 } },
      { id: 'a2-v1', itemKey: 'K2', version: 1, isActive: true, metadata: { displayOrder: 2 } },
      { id: 'a3-v3', itemKey: 'K3', version: 3, isActive: true, metadata: { displayOrder: 3 } },
      {
        id: 'a4-removed',
        itemKey: 'K4',
        version: 1,
        isActive: false,
        metadata: { displayOrder: 4 },
      },
    ] as unknown as Activity[];

    const active = filterActiveActivitiesForVersion(rows, 2);
    expect(active.map((a) => a.id)).toEqual(['a1-v2', 'a2-v1']);
  });
});
