import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { normalizeUserRole } from '../access/access.constants';
import { Intelligence } from '../entities/intelligence.entity';
import { Person } from '../entities/person.entity';
import { Physical } from '../entities/physical.entity';
import { Role } from '../entities/role.entity';
import { Support } from '../entities/support.entity';
import type { ConsentScope } from '../project-o/project-o.interfaces';
import { ProjectOStubGuardService } from '../project-o/project-o-guard.service';
import type { RehearseDto } from './dto/rehearse.dto';
import {
  rehearsePlacement,
  resolveIntelligenceProfile,
  type RehearseResult,
  type TwinWorksRoleDefinition,
  type TwinWorksSupportDefinition,
} from './engine';

export interface RehearsePlacementResponse extends RehearseResult {
  personId: string;
  roleId: string;
  roleName: string;
  stream: string;
  idStub: boolean;
  consentStub: boolean;
  consentScope: ConsentScope;
  confirmedValuesOnly: true;
}

export interface RehearseOptions {
  viewerRole?: string;
}

@Injectable()
export class TwinWorksService {
  constructor(
    @InjectRepository(Role)
    private readonly roleRepository: Repository<Role>,
    @InjectRepository(Support)
    private readonly supportRepository: Repository<Support>,
    @InjectRepository(Person)
    private readonly personRepository: Repository<Person>,
    @InjectRepository(Intelligence)
    private readonly intelligenceRepository: Repository<Intelligence>,
    @InjectRepository(Physical)
    private readonly physicalRepository: Repository<Physical>,
    private readonly projectOGuard: ProjectOStubGuardService,
  ) {}

  async listRoles(stream?: string): Promise<Role[]> {
    const where = stream ? { stream } : {};
    return this.roleRepository.find({
      where,
      order: { id: 'ASC' },
    });
  }

  async listSupports(): Promise<Support[]> {
    return this.supportRepository.find({
      order: { id: 'ASC' },
    });
  }

  async rehearse(dto: RehearseDto, options?: RehearseOptions): Promise<RehearsePlacementResponse> {
    const person = await this.personRepository.findOne({ where: { id: dto.personId } });
    if (!person) {
      throw new NotFoundException(`Person with ID ${dto.personId} not found`);
    }

    const isEmployer = normalizeUserRole(options?.viewerRole) === 'EMPLOYER';
    const consentScope: ConsentScope = isEmployer ? 'SHOWING_TO_EMPLOYERS' : 'MATCHING';

    // Spec 4.4 / E3: enforce Project O identity/consent check (EMPLOYER requires SHOWING_TO_EMPLOYERS)
    const guardResult = await this.projectOGuard.checkAndGuard(person, consentScope);

    const role = await this.roleRepository.findOne({ where: { id: dto.roleId } });
    if (!role) {
      throw new NotFoundException(`Role with ID "${dto.roleId}" not found`);
    }

    const allSupports = await this.supportRepository.find();
    const supportsById: Record<string, TwinWorksSupportDefinition> = {};
    for (const sup of allSupports) {
      supportsById[sup.id] = {
        id: sup.id,
        label: sup.label,
        what: sup.what,
        helps: sup.helps ?? {},
        physicalHelps: sup.physicalHelps ?? {},
        source: sup.source,
      };
    }

    const requestedSupports = dto.supports ?? [];
    for (const supportId of requestedSupports) {
      if (!supportsById[supportId]) {
        throw new BadRequestException(`Unknown support ID: "${supportId}"`);
      }
    }

    const intelligence = await this.intelligenceRepository.findOne({
      where: { personId: dto.personId },
    });
    if (!intelligence || !intelligence.data) {
      throw new UnprocessableEntityException(
        `Intelligence profile not found for person ${dto.personId}`,
      );
    }

    let profile;
    try {
      profile = resolveIntelligenceProfile(intelligence.data, intelligence.meta);
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Incomplete intelligence profile';
      throw new UnprocessableEntityException(detail);
    }

    const physical = await this.physicalRepository.findOne({
      where: { personId: dto.personId },
    });

    const roleDef: TwinWorksRoleDefinition = {
      id: role.id,
      name: role.name,
      family: role.family,
      stream: role.stream,
      demand: role.demand,
      physicalMinimums: role.physicalMinimums ?? {},
      colourVisionCheck: Boolean(role.colourVisionCheck),
      source: role.source,
      tagging: role.tagging,
      legalConditions: role.legalConditions ?? [],
    };

    let result: RehearseResult;
    try {
      result = rehearsePlacement(
        profile,
        physical?.data ?? null,
        roleDef,
        requestedSupports,
        supportsById,
      );
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Rehearsal failed';
      throw new BadRequestException(detail);
    }

    return {
      personId: dto.personId,
      roleId: role.id,
      roleName: role.name,
      stream: role.stream,
      ...result,
      idStub: guardResult.idStub,
      consentStub: guardResult.consentStub,
      consentScope,
      confirmedValuesOnly: true,
    };
  }
}
