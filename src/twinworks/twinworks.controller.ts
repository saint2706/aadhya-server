import { Body, Controller, Get, Post, Query, UseGuards, Version } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { RehearseDto } from './dto/rehearse.dto';
import { TwinWorksService } from './twinworks.service';

@Controller({
  path: 'twinworks',
  version: '1',
})
@UseGuards(JwtAuthGuard, RolesGuard)
export class TwinWorksController {
  constructor(private readonly twinWorksService: TwinWorksService) {}

  @Get('roles')
  @Version('1')
  async listRoles(@Query('stream') stream?: string) {
    return this.twinWorksService.listRoles(stream);
  }

  @Get('supports')
  @Version('1')
  async listSupports() {
    return this.twinWorksService.listSupports();
  }

  @Post('rehearse')
  @Version('1')
  @Roles('URF_ADMIN', 'TEACHER', 'FACILITATOR')
  async rehearse(@Body() dto: RehearseDto) {
    return this.twinWorksService.rehearse(dto);
  }
}
