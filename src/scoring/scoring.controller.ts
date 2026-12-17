import { Controller, Param, ParseUUIDPipe, Post, UseGuards, Version } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ScoringRecomputeService } from './scoring-recompute.service';

@Controller({
  path: 'scoring',
  version: '1',
})
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('URF_ADMIN')
export class ScoringController {
  constructor(private readonly recomputeService: ScoringRecomputeService) {}

  @Post('recompute/:personId')
  @Version('1')
  async recomputePerson(@Param('personId', new ParseUUIDPipe()) personId: string) {
    return this.recomputeService.recomputePerson(personId);
  }

  @Post('recompute-all')
  @Version('1')
  async recomputeAll() {
    return this.recomputeService.recomputeAll();
  }
}
