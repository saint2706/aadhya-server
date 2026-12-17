import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { LinkTypePermission } from '../entities/link-type-permission.entity';
import { Person } from '../entities/person.entity';
import { Relationships } from '../entities/relationships.entity';
import { RolePermission } from '../entities/role-permission.entity';
import type { ProjectOConsentService } from '../project-o/project-o.interfaces';
import { PROJECT_O_CONSENT_SERVICE } from '../project-o/project-o.tokens';
import {
  ACTIVE_LINK_TYPES,
  DEFAULT_LINK_TYPE_PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  normalizeUserRole,
  scopeToRequiredLinkType,
  type ActiveLinkType,
  type LinkType,
  type PermissionAction,
  type PermissionScope,
  type UserRole,
} from './access.constants';
import type { CreateAccessLinkDto } from './dto/create-access-link.dto';
import type {
  DeleteAccessLinkDto,
  UpdateLinkTypePermissionDto,
} from './dto/delete-access-link.dto';

export interface AccessCheckParams {
  userId?: string | null;
  role?: string | null;
  action: PermissionAction;
  targetPersonId?: string | null;
  allowSelf?: boolean;
}

export interface AccessDecision {
  allowed: boolean;
  role: UserRole | null;
  action: PermissionAction;
  scope: PermissionScope;
  reason?: string;
}

@Injectable()
export class AccessService {
  constructor(
    @InjectRepository(RolePermission)
    private readonly rolePermissionRepository: Repository<RolePermission>,
    @InjectRepository(LinkTypePermission)
    private readonly linkTypePermissionRepository: Repository<LinkTypePermission>,
    @InjectRepository(Relationships)
    private readonly relationshipsRepository: Repository<Relationships>,
    @InjectRepository(Person)
    private readonly personRepository: Repository<Person>,
    @Inject(PROJECT_O_CONSENT_SERVICE)
    private readonly consentService: ProjectOConsentService,
  ) {}

  async getPermissionScope(role: UserRole, action: PermissionAction): Promise<PermissionScope> {
    const row = await this.rolePermissionRepository.findOne({
      where: { role, action },
    });
    return row?.scope ?? 'NONE';
  }

  async isLinkTypePermitted(linkType: LinkType, action: PermissionAction): Promise<boolean> {
    if (linkType === 'STUDENT_STUDENT') {
      return false;
    }
    const row = await this.linkTypePermissionRepository.findOne({
      where: { linkType, action, active: true },
    });
    return Boolean(row);
  }

  async hasActiveLink(
    actorId: string,
    targetPersonId: string,
    relationType: ActiveLinkType,
  ): Promise<boolean> {
    const link = await this.relationshipsRepository.findOne({
      where: {
        personId: actorId,
        relatedPersonId: targetPersonId,
        relationType,
        deletedAt: IsNull(),
      },
    });
    return Boolean(link);
  }

  async checkAccess(params: AccessCheckParams): Promise<AccessDecision> {
    const normalizedRole = normalizeUserRole(params.role);
    if (!params.userId || !normalizedRole) {
      return {
        allowed: false,
        role: normalizedRole,
        action: params.action,
        scope: 'NONE',
        reason: 'Missing authenticated user or unrecognized role',
      };
    }

    const scope = await this.getPermissionScope(normalizedRole, params.action);

    if (scope === 'ALL') {
      return {
        allowed: true,
        role: normalizedRole,
        action: params.action,
        scope,
      };
    }

    if (params.allowSelf && params.targetPersonId && params.targetPersonId === params.userId) {
      return {
        allowed: true,
        role: normalizedRole,
        action: params.action,
        scope: 'SELF',
      };
    }

    if (scope === 'NONE') {
      return {
        allowed: false,
        role: normalizedRole,
        action: params.action,
        scope,
        reason: `Role ${normalizedRole} is not permitted to perform ${params.action}`,
      };
    }

    if (scope === 'SELF') {
      if (!params.targetPersonId) {
        return {
          allowed: false,
          role: normalizedRole,
          action: params.action,
          scope,
          reason: 'Target personId is required for SELF scope',
        };
      }
      const isSelf = params.targetPersonId === params.userId;
      return {
        allowed: isSelf,
        role: normalizedRole,
        action: params.action,
        scope,
        ...(isSelf ? {} : { reason: 'Access restricted to own record (SELF)' }),
      };
    }

    if (scope === 'OWN_STUDENTS' || scope === 'OWN_CHILD') {
      if (!params.targetPersonId) {
        return {
          allowed: false,
          role: normalizedRole,
          action: params.action,
          scope,
          reason: `Target personId is required for ${scope} scope`,
        };
      }

      const requiredLinkType = scopeToRequiredLinkType(scope);
      if (!requiredLinkType) {
        return {
          allowed: false,
          role: normalizedRole,
          action: params.action,
          scope,
          reason: 'No active link type configured for scope',
        };
      }

      const linkTypeAllowed = await this.isLinkTypePermitted(requiredLinkType, params.action);
      if (!linkTypeAllowed) {
        return {
          allowed: false,
          role: normalizedRole,
          action: params.action,
          scope,
          reason: `Link type ${requiredLinkType} does not grant ${params.action}`,
        };
      }

      const linked = await this.hasActiveLink(
        params.userId,
        params.targetPersonId,
        requiredLinkType,
      );
      return {
        allowed: linked,
        role: normalizedRole,
        action: params.action,
        scope,
        ...(linked ? {} : { reason: `No active ${requiredLinkType} link for target person` }),
      };
    }

    if (scope === 'CONSENT_SCOPED') {
      if (!params.targetPersonId) {
        return {
          allowed: false,
          role: normalizedRole,
          action: params.action,
          scope,
          reason: 'Target personId is required for CONSENT_SCOPED access',
        };
      }

      const consent = await this.consentService.check(
        params.targetPersonId,
        'SHOWING_TO_EMPLOYERS',
      );
      return {
        allowed: Boolean(consent?.allowed),
        role: normalizedRole,
        action: params.action,
        scope,
        ...(consent?.allowed
          ? {}
          : { reason: consent?.reason ?? 'Employer consent (SHOWING_TO_EMPLOYERS) not granted' }),
      };
    }

    return {
      allowed: false,
      role: normalizedRole,
      action: params.action,
      scope: 'NONE',
      reason: 'Default deny',
    };
  }

  async createLink(dto: CreateAccessLinkDto, createdBy: string): Promise<Relationships> {
    if (dto.personId === dto.relatedPersonId) {
      throw new BadRequestException('personId and relatedPersonId must be different');
    }

    const [actor, target] = await Promise.all([
      this.personRepository.findOne({ where: { id: dto.personId, deletedAt: IsNull() } }),
      this.personRepository.findOne({ where: { id: dto.relatedPersonId, deletedAt: IsNull() } }),
    ]);

    if (!actor) {
      throw new NotFoundException(`Person with ID ${dto.personId} not found`);
    }
    if (!target) {
      throw new NotFoundException(`Related person with ID ${dto.relatedPersonId} not found`);
    }

    const existing = await this.relationshipsRepository.findOne({
      where: {
        personId: dto.personId,
        relatedPersonId: dto.relatedPersonId,
        relationType: dto.relationType,
        deletedAt: IsNull(),
      },
    });
    if (existing) {
      return existing;
    }

    const created = this.relationshipsRepository.create({
      personId: dto.personId,
      relatedPersonId: dto.relatedPersonId,
      relationType: dto.relationType,
      data: { createdBy },
    });
    return this.relationshipsRepository.save(created);
  }

  async deleteLinkById(id: string): Promise<{ deleted: true; id: string }> {
    const existing = await this.relationshipsRepository.findOne({
      where: { id, deletedAt: IsNull() },
    });
    if (!existing) {
      throw new NotFoundException(`Access link with ID ${id} not found`);
    }
    existing.deletedAt = new Date();
    await this.relationshipsRepository.save(existing);
    return { deleted: true, id: existing.id };
  }

  async deleteLink(dto: DeleteAccessLinkDto): Promise<{ deleted: true; id: string }> {
    if (dto.id) {
      return this.deleteLinkById(dto.id);
    }

    if (!dto.personId || !dto.relatedPersonId || !dto.relationType) {
      throw new BadRequestException(
        'Provide either id or (personId, relatedPersonId, relationType) to delete a link',
      );
    }

    const existing = await this.relationshipsRepository.findOne({
      where: {
        personId: dto.personId,
        relatedPersonId: dto.relatedPersonId,
        relationType: dto.relationType,
        deletedAt: IsNull(),
      },
    });

    if (!existing) {
      throw new NotFoundException('Matching active access link not found');
    }

    existing.deletedAt = new Date();
    await this.relationshipsRepository.save(existing);
    return { deleted: true, id: existing.id };
  }

  async listLinks(filter?: {
    personId?: string;
    relatedPersonId?: string;
    relationType?: string;
  }): Promise<Relationships[]> {
    const where: Record<string, unknown> = {
      deletedAt: IsNull(),
      relationType: filter?.relationType ?? In([...ACTIVE_LINK_TYPES]),
    };
    if (filter?.personId) {
      where.personId = filter.personId;
    }
    if (filter?.relatedPersonId) {
      where.relatedPersonId = filter.relatedPersonId;
    }
    return this.relationshipsRepository.find({
      where,
      order: { createdAt: 'DESC' },
    });
  }

  async listRolePermissions(): Promise<RolePermission[]> {
    return this.rolePermissionRepository.find({
      order: { role: 'ASC', action: 'ASC' },
    });
  }

  async listLinkTypePermissions(): Promise<LinkTypePermission[]> {
    return this.linkTypePermissionRepository.find({
      order: { linkType: 'ASC', action: 'ASC' },
    });
  }

  async upsertLinkTypePermission(dto: UpdateLinkTypePermissionDto): Promise<LinkTypePermission> {
    const existing = await this.linkTypePermissionRepository.findOne({
      where: { linkType: dto.linkType, action: dto.action },
    });
    if (existing) {
      existing.active = dto.active;
      return this.linkTypePermissionRepository.save(existing);
    }
    const created = this.linkTypePermissionRepository.create({
      linkType: dto.linkType,
      action: dto.action,
      active: dto.active,
    });
    return this.linkTypePermissionRepository.save(created);
  }

  async seedDefaults(): Promise<{ rolePermissions: number; linkTypePermissions: number }> {
    await this.rolePermissionRepository
      .createQueryBuilder()
      .insert()
      .into(RolePermission)
      .values(DEFAULT_ROLE_PERMISSIONS.map((r) => ({ ...r })))
      .orIgnore()
      .execute();

    await this.linkTypePermissionRepository
      .createQueryBuilder()
      .insert()
      .into(LinkTypePermission)
      .values(DEFAULT_LINK_TYPE_PERMISSIONS.map((r) => ({ ...r })))
      .orIgnore()
      .execute();

    return {
      rolePermissions: DEFAULT_ROLE_PERMISSIONS.length,
      linkTypePermissions: DEFAULT_LINK_TYPE_PERMISSIONS.length,
    };
  }
}
