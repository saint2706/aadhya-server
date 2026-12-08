import { NotFoundException } from '@nestjs/common';
import { LensAssessment } from '../entities/lens-assessment.entity';
import { LensConsent } from '../entities/lens-consent.entity';
import { Person } from '../entities/person.entity';
import { LensAssessmentsService } from './lens-assessments.service';
import { LensSeedService } from './lens-seed.service';
import { ConsentRequiredError, ProjectOService } from './project-o.service';
import { IncompleteAssessmentError, LensScoringService } from './scoring.service';

describe('LensAssessmentsService Vertical Slice', () => {
  const seedService = new LensSeedService();
  const scoringService = new LensScoringService();
  const projectOService = new ProjectOService();

  const createService = () => {
    const store = new Map<string, LensAssessment>();
    const mockAssessmentRepo = {
      create: jest.fn((data: Partial<LensAssessment>) => ({
        id: '660e8400-e29b-41d4-a716-446655440001',
        createdAt: new Date(),
        updatedAt: new Date(),
        ...data,
      })),
      save: jest.fn(async (entity: LensAssessment) => {
        store.set(entity.id, { ...entity });
        return store.get(entity.id)!;
      }),
      findOne: jest.fn(async ({ where }: { where: { id: string } }) => store.get(where.id) ?? null),
    };
    const mockConsentRepo = {
      findOne: jest.fn(),
    };
    const mockPersonRepo = {
      findOne: jest.fn(),
    };

    const service = new LensAssessmentsService(
      mockAssessmentRepo as any,
      mockConsentRepo as any,
      mockPersonRepo as any,
      seedService,
      scoringService,
      projectOService,
    );

    return { service, mockAssessmentRepo, mockConsentRepo, mockPersonRepo };
  };

  it('loads 64 EBA_OBS items from read-only seed and falls back UI es/hi to en', () => {
    const localized = seedService.getLocalizedInstrument('EBA_OBS', 'es');
    expect(localized.language).toBe('en');
    expect(localized.requestedLocale).toBe('es');
    expect(localized.items).toHaveLength(64);
    expect(() => seedService.getInstrumentSeed('UNKNOWN')).toThrow(NotFoundException);
  });

  it('enforces Project O consent on start, saves answers, throws 422 when incomplete, and scores ZERO_FLOOR_V1 on complete', async () => {
    const { service, mockConsentRepo, mockPersonRepo } = createService();
    const personId = '550e8400-e29b-41d4-a716-446655440000';
    mockPersonRepo.findOne.mockResolvedValue({ id: personId } as Person);

    // Missing consent throws 403 ConsentRequiredError
    mockConsentRepo.findOne.mockResolvedValueOnce(null);
    await expect(
      service.startAssessment({
        instrumentCode: 'EBA_OBS',
        subjectPersonId: personId,
        subjectStudentId: 'GA-05-DEM-00107-1',
        respondentRole: 'TEACHER',
        observerCode: 'T-A',
      }),
    ).rejects.toThrow(ConsentRequiredError);

    // Sample DEM consent allows start
    mockConsentRepo.findOne.mockResolvedValueOnce({
      studentId: 'GA-05-DEM-00107-1',
      school: 'DEM',
      sample: true,
      scopes: [],
      withdrawnAt: null,
    } as Partial<LensConsent>);

    const started = await service.startAssessment(
      {
        instrumentCode: 'EBA_OBS',
        subjectPersonId: personId,
        subjectStudentId: 'GA-05-DEM-00107-1',
        respondentRole: 'TEACHER',
        observerCode: 'T-A',
        language: 'en',
        nepStage: 'Secondary',
      },
      personId,
    );
    expect(started.status).toBe('in_progress');

    // Completing with 63/64 throws 422 IncompleteAssessmentError
    const seed = seedService.getInstrumentSeed('EBA_OBS');
    for (const item of seed.items.slice(0, 63)) {
      await service.submitAnswer({
        assessmentId: started.id,
        itemKey: item.itemKey,
        responseCode: item.domainCode === 'N' ? 1 : 3,
      });
    }
    await expect(service.completeAssessment({ assessmentId: started.id })).rejects.toThrow(
      IncompleteAssessmentError,
    );

    // Submit final item and complete
    const lastItem = seed.items[63];
    await service.submitAnswer({
      assessmentId: started.id,
      itemKey: lastItem.itemKey,
      responseCode: lastItem.domainCode === 'N' ? 1 : 3,
    });

    const completed = await service.completeAssessment({ assessmentId: started.id });
    expect(completed.status).toBe('completed');
    const nDomain = completed.scoring.domains.find((d) => d.code === 'N')!;
    expect(nDomain.points).toBe(40);
    expect(nDomain.band).toBe('GREEN');
    expect(completed.scoring.top3[0]).toBe('N');
  });
});
