import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { LensAssessment } from '../entities/lens-assessment.entity';
import { LensConsent } from '../entities/lens-consent.entity';
import { Person } from '../entities/person.entity';
import {
  CompleteLensAssessmentDto,
  StartLensAssessmentDto,
  SubmitLensAnswerDto,
} from './dto/lens-assessment.dto';
import { LensSeedService } from './lens-seed.service';
import { ProjectOService } from './project-o.service';
import { LensScoringService } from './scoring.service';

@Injectable()
export class LensAssessmentsService {
  constructor(
    @InjectRepository(LensAssessment)
    private readonly assessmentRepository: Repository<LensAssessment>,
    @InjectRepository(LensConsent)
    private readonly consentRepository: Repository<LensConsent>,
    @InjectRepository(Person)
    private readonly personRepository: Repository<Person>,
    private readonly lensSeedService: LensSeedService,
    private readonly lensScoringService: LensScoringService,
    private readonly projectOService: ProjectOService,
  ) {}

  async startAssessment(dto: StartLensAssessmentDto, actorId?: string): Promise<LensAssessment> {
    const seed = this.lensSeedService.getInstrumentSeed(dto.instrumentCode);

    const person = await this.personRepository.findOne({
      where: { id: dto.subjectPersonId, deletedAt: IsNull() },
    });
    if (!person) {
      throw new NotFoundException(`Person with ID ${dto.subjectPersonId} not found`);
    }

    if (dto.subjectStudentId) {
      const consent = await this.consentRepository.findOne({
        where: { studentId: dto.subjectStudentId, deletedAt: IsNull() },
      });
      this.projectOService.assertAssessmentConsent(
        consent
          ? {
              studentId: consent.studentId,
              school: consent.school,
              scopes: consent.scopes,
              sample: consent.sample,
              withdrawnAt: consent.withdrawnAt,
            }
          : null,
      );
    }

    const assessment = this.assessmentRepository.create({
      instrumentCode: seed.instrument.code,
      instrumentVersion: seed.instrument.version,
      subjectPersonId: dto.subjectPersonId,
      subjectStudentId: dto.subjectStudentId ?? null,
      respondentRole: dto.respondentRole,
      observerCode: dto.observerCode,
      language: dto.language ?? 'en',
      schoolName: dto.schoolName ?? null,
      nepStage: dto.nepStage ?? null,
      status: 'in_progress',
      answers: {},
      result: null,
      completedAt: null,
      createdByPersonId: actorId ?? null,
    });

    return await this.assessmentRepository.save(assessment);
  }

  async submitAnswer(dto: SubmitLensAnswerDto) {
    const assessment = await this.findOne(dto.assessmentId);
    if (assessment.status === 'completed') {
      throw new BadRequestException('Completed Lens assessment cannot be modified');
    }

    const seed = this.lensSeedService.getInstrumentSeed(assessment.instrumentCode);
    const validItem = seed.items.some((item) => item.itemKey === dto.itemKey);
    if (!validItem) {
      throw new BadRequestException(
        `Unknown itemKey ${dto.itemKey} for instrument ${assessment.instrumentCode}`,
      );
    }

    this.lensScoringService.pointsForCode(dto.responseCode);

    const updatedAnswers = {
      ...(assessment.answers ?? {}),
      [dto.itemKey]: dto.responseCode,
    };
    assessment.answers = updatedAnswers;
    const saved = await this.assessmentRepository.save(assessment);

    return {
      assessmentId: saved.id,
      itemKey: dto.itemKey,
      responseCode: dto.responseCode,
      answeredCount: Object.keys(saved.answers).length,
      totalItems: seed.items.length,
    };
  }

  async completeAssessment(dto: CompleteLensAssessmentDto) {
    const assessment = await this.findOne(dto.assessmentId);
    const seed = this.lensSeedService.getInstrumentSeed(assessment.instrumentCode);

    const scoring = this.lensScoringService.scoreAssessment({
      instrument: seed.instrument,
      items: seed.items,
      answers: assessment.answers ?? {},
      bands: seed.bands,
      options: { allowSkippedItems: false },
    });

    assessment.status = 'completed';
    assessment.result = scoring;
    assessment.completedAt = new Date();
    const saved = await this.assessmentRepository.save(assessment);

    return {
      assessmentId: saved.id,
      status: saved.status,
      completedAt: saved.completedAt,
      scoring,
    };
  }

  async findOne(id: string): Promise<LensAssessment> {
    const assessment = await this.assessmentRepository.findOne({
      where: { id, deletedAt: IsNull() },
    });
    if (!assessment) {
      throw new NotFoundException(`Lens assessment with ID ${id} not found`);
    }
    return assessment;
  }
}
