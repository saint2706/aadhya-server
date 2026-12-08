import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
  Version,
} from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import {
  CompleteLensAssessmentDto,
  StartLensAssessmentDto,
  SubmitLensAnswerDto,
} from './dto/lens-assessment.dto';
import { LensAssessmentsService } from './lens-assessments.service';
import { LensSeedService } from './lens-seed.service';

@Controller({
  path: 'lens',
  version: '1',
})
@UseGuards(RolesGuard)
@Roles('educator', 'admin', 'parent', 'facilitator', 'user')
export class LensController {
  constructor(
    private readonly lensSeedService: LensSeedService,
    private readonly lensAssessmentsService: LensAssessmentsService,
  ) {}

  @Get('instruments/:code')
  @Version('1')
  getInstrument(@Param('code') code: string, @Query('lang') lang?: string) {
    return this.lensSeedService.getLocalizedInstrument(code, lang);
  }

  @Post('assessments/start')
  @Version('1')
  async startAssessment(@Body() dto: StartLensAssessmentDto, @CurrentUser() user: any) {
    return await this.lensAssessmentsService.startAssessment(dto, user?.id);
  }

  @Post('assessments/answer')
  @Version('1')
  async submitAnswer(@Body() dto: SubmitLensAnswerDto) {
    return await this.lensAssessmentsService.submitAnswer(dto);
  }

  @Post('assessments/complete')
  @Version('1')
  async completeAssessment(@Body() dto: CompleteLensAssessmentDto) {
    return await this.lensAssessmentsService.completeAssessment(dto);
  }

  @Get('assessments/:id')
  @Version('1')
  async findOne(@Param('id', new ParseUUIDPipe()) id: string) {
    return await this.lensAssessmentsService.findOne(id);
  }
}
